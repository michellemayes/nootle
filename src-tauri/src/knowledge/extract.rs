//! Turns files and web pages into plain text for the knowledge base: PDFs,
//! Word, PowerPoint and Excel files, Markdown, plain text, HTML, and
//! bookmark files (whose page is fetched by the indexer).

use anyhow::{anyhow, bail, Context, Result};
use quick_xml::events::Event;
use quick_xml::Reader;
use std::io::{Cursor, Read};
use std::path::Path;

/// Text from one part of a document.
#[derive(Debug, Clone, PartialEq)]
pub struct Section {
    /// Where it came from: "Page 3", "Slide 2", "Sheet: Budget".
    pub locator: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Extracted {
    /// The document's own title (a Markdown heading, an HTML `<title>`), if it has one.
    pub title: Option<String>,
    pub sections: Vec<Section>,
}

/// The largest file read, so a stray disk image doesn't stall indexing.
pub const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;
/// The most bytes one Office file may inflate to, over all its parts, so a
/// small crafted archive can't grow into gigabytes.
const MAX_INFLATED_BYTES: u64 = MAX_FILE_BYTES;
/// The most text kept from one document, over all its sections.
const MAX_TEXT_BYTES: usize = MAX_FILE_BYTES as usize;
/// Slides or sheets past this in one file are skipped.
const MAX_PARTS: usize = 1_000;

/// The format of a file Nootle can read, from its extension.
pub fn kind_for_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "pdf" => "pdf",
        "docx" => "docx",
        "pptx" => "pptx",
        "xlsx" => "xlsx",
        "md" | "markdown" | "mdx" => "markdown",
        "txt" | "text" | "rst" | "org" | "csv" | "tsv" => "text",
        "html" | "htm" => "html",
        "webloc" | "url" => "bookmark",
        _ => return None,
    })
}

/// Reads a document of `kind` from its bytes. Bookmarks are handled by the
/// indexer, which fetches the page they point to (see `bookmark_url`).
pub fn extract(kind: &str, bytes: &[u8]) -> Result<Extracted> {
    let mut extracted = extract_unbounded(kind, bytes)?;
    cap_text(&mut extracted.sections, MAX_TEXT_BYTES);
    Ok(extracted)
}

/// Drops text past `limit` bytes, keeping whole sections where it can.
fn cap_text(sections: &mut Vec<Section>, limit: usize) {
    let mut left = limit;
    let mut keep = 0;
    for section in sections.iter_mut() {
        keep += 1;
        if section.text.len() >= left {
            let mut cut = left;
            while !section.text.is_char_boundary(cut) {
                cut -= 1;
            }
            section.text.truncate(cut);
            break;
        }
        left -= section.text.len();
    }
    sections.truncate(keep);
}

fn extract_unbounded(kind: &str, bytes: &[u8]) -> Result<Extracted> {
    match kind {
        "pdf" => pdf(bytes),
        "docx" => docx(bytes),
        "pptx" => pptx(bytes),
        "xlsx" => xlsx(bytes),
        "markdown" => {
            let text = decode_text(bytes);
            Ok(whole(markdown_title(&text), text))
        }
        "text" => Ok(whole(None, decode_text(bytes))),
        "html" | "web" => {
            let (title, text) = html_to_text(&decode_text(bytes));
            Ok(whole(title, text))
        }
        other => Err(anyhow!("Unsupported document type: {other}")),
    }
}

/// The web address a `.webloc` (macOS) or `.url` (Windows) bookmark points to.
pub fn bookmark_url(bytes: &[u8]) -> Option<String> {
    let text = decode_text(bytes);
    // .url files are INI: `URL=https://…`.
    let from_ini = text.lines().find_map(|line| {
        let (key, value) = line.split_once('=')?;
        key.trim()
            .eq_ignore_ascii_case("url")
            .then(|| value.trim().to_string())
    });
    // .webloc files are a plist with the address in a <string>.
    let from_plist = || {
        let start = text.find("<string>")? + "<string>".len();
        let end = start + text[start..].find("</string>")?;
        Some(decode_entities(text[start..end].trim()))
    };
    from_ini
        .or_else(from_plist)
        .filter(|u| u.starts_with("http://") || u.starts_with("https://"))
}

/// A document read as one section, without pages or slides.
fn whole(title: Option<String>, text: String) -> Extracted {
    Extracted {
        title,
        sections: vec![Section {
            locator: None,
            text,
        }],
    }
}

fn decode_text(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

fn markdown_title(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find_map(|l| l.strip_prefix("# "))
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

fn pdf(bytes: &[u8]) -> Result<Extracted> {
    #[cfg(not(test))]
    let pages = super::pdf_worker::pages(bytes)?;
    #[cfg(test)]
    let pages = pdf_pages_in_process(bytes)?;
    Ok(Extracted {
        title: None,
        sections: pages
            .into_iter()
            .take(MAX_PARTS)
            .enumerate()
            .map(|(i, text)| Section {
                locator: Some(format!("Page {}", i + 1)),
                text,
            })
            .collect(),
    })
}

/// Reads a PDF in this process, with no memory bound: only the PDF reader
/// child (`pdf_worker`) calls it outside tests.
pub(crate) fn pdf_pages_in_process(bytes: &[u8]) -> Result<Vec<String>> {
    // The PDF parser panics on some malformed files; one bad PDF must not
    // take down indexing.
    let mut pages = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(bytes))
        .map_err(|_| anyhow!("Couldn't read this PDF"))?
        .map_err(|e| anyhow!("Couldn't read this PDF: {e}"))?;
    pages.truncate(MAX_PARTS);
    let mut sections: Vec<Section> = pages
        .into_iter()
        .map(|text| Section {
            locator: None,
            text,
        })
        .collect();
    cap_text(&mut sections, MAX_TEXT_BYTES);
    Ok(sections.into_iter().map(|s| s.text).collect())
}

/// An Office file: a zip of XML parts, read under one inflate budget for the
/// whole file.
struct Office<'a> {
    archive: zip::ZipArchive<Cursor<&'a [u8]>>,
    inflate_left: u64,
}

impl<'a> Office<'a> {
    fn open(bytes: &'a [u8]) -> Result<Self> {
        Ok(Self {
            archive: zip::ZipArchive::new(Cursor::new(bytes)).context("Not a valid Office file")?,
            inflate_left: MAX_INFLATED_BYTES,
        })
    }

    fn part(&mut self, name: &str) -> Result<String> {
        let file = self.archive.by_name(name)?;
        let mut bytes = Vec::new();
        file.take(self.inflate_left + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > self.inflate_left {
            self.inflate_left = 0;
            bail!("This Office file inflates to more than 50 MB");
        }
        self.inflate_left -= bytes.len() as u64;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

/// Text inside `<…:t>` elements, with a line break after each paragraph
/// (`<…:p>`), which is how Word and PowerPoint store their text.
fn ooxml_text(xml: &str) -> String {
    let mut reader = Reader::from_str(xml);
    let mut out = String::new();
    let mut in_text = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) if e.local_name().as_ref() == b"t" => in_text = true,
            Ok(Event::End(e)) => match e.local_name().as_ref() {
                b"t" => in_text = false,
                b"p" => out.push('\n'),
                _ => {}
            },
            Ok(Event::Empty(e)) => match e.local_name().as_ref() {
                b"tab" => out.push('\t'),
                b"br" => out.push('\n'),
                _ => {}
            },
            Ok(Event::Text(t)) if in_text => out.push_str(&t.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(r)) if in_text => push_entity(&mut out, &r),
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    out
}

fn push_entity(out: &mut String, r: &quick_xml::events::BytesRef) {
    if let Ok(Some(c)) = r.resolve_char_ref() {
        out.push(c);
    } else if let Some(s) = r
        .decode()
        .ok()
        .and_then(|name| quick_xml::escape::resolve_xml_entity(&name))
    {
        out.push_str(s);
    }
}

fn docx(bytes: &[u8]) -> Result<Extracted> {
    let mut office = Office::open(bytes)?;
    Ok(whole(None, ooxml_text(&office.part("word/document.xml")?)))
}

fn pptx(bytes: &[u8]) -> Result<Extracted> {
    let mut office = Office::open(bytes)?;
    let mut slides: Vec<(u32, String)> = office
        .archive
        .file_names()
        .filter_map(|name| {
            let name = name.ok()?;
            let n = name
                .strip_prefix("ppt/slides/slide")?
                .strip_suffix(".xml")?
                .parse()
                .ok()?;
            Some((n, name.to_string()))
        })
        .collect();
    slides.sort();
    slides.truncate(MAX_PARTS);
    let mut sections = Vec::with_capacity(slides.len());
    for (n, name) in slides {
        sections.push(Section {
            locator: Some(format!("Slide {n}")),
            text: ooxml_text(&office.part(&name)?),
        });
    }
    Ok(Extracted {
        title: None,
        sections,
    })
}

/// Rows past this in a sheet are skipped; a data dump isn't knowledge.
const MAX_SHEET_ROWS: usize = 5_000;

fn xlsx(bytes: &[u8]) -> Result<Extracted> {
    let mut office = Office::open(bytes)?;
    let shared = office
        .part("xl/sharedStrings.xml")
        .map(|xml| shared_strings(&xml))
        .unwrap_or_default();
    let rels = office
        .part("xl/_rels/workbook.xml.rels")
        .unwrap_or_default();
    let workbook = office.part("xl/workbook.xml")?;
    let mut sections = Vec::new();
    let mut read = std::collections::HashSet::new();
    let mut text_left = MAX_TEXT_BYTES;
    for (name, rel_id) in sheet_names(&workbook).into_iter().take(MAX_PARTS) {
        let Some(target) = relationship_target(&rels, &rel_id) else {
            continue;
        };
        let path = match target.strip_prefix('/') {
            Some(absolute) => absolute.to_string(),
            None => format!("xl/{target}"),
        };
        if !read.insert(path.clone()) {
            continue;
        }
        let xml = match office.part(&path) {
            Ok(xml) => xml,
            Err(_) if office.inflate_left == 0 => break,
            Err(_) => continue,
        };
        let text = sheet_text(&xml, &shared, text_left);
        text_left -= text.len();
        sections.push(Section {
            locator: Some(format!("Sheet: {name}")),
            text,
        });
        if text_left == 0 {
            break;
        }
    }
    Ok(Extracted {
        title: None,
        sections,
    })
}

fn attr(e: &quick_xml::events::BytesStart, key: &[u8]) -> Option<String> {
    e.attributes()
        .flatten()
        .find(|a| a.key.as_ref() == key || a.key.local_name().as_ref() == key)
        .and_then(|a| {
            a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .ok()
                .map(|v| v.into_owned())
        })
}

/// The workbook's sheets in tab order, as (name, relationship id).
fn sheet_names(workbook: &str) -> Vec<(String, String)> {
    let mut reader = Reader::from_str(workbook);
    let mut sheets = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Empty(e)) | Ok(Event::Start(e)) if e.local_name().as_ref() == b"sheet" => {
                if let (Some(name), Some(id)) = (attr(&e, b"name"), attr(&e, b"r:id")) {
                    sheets.push((name, id));
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    sheets
}

fn relationship_target(rels: &str, id: &str) -> Option<String> {
    let mut reader = Reader::from_str(rels);
    loop {
        match reader.read_event() {
            Ok(Event::Empty(e)) | Ok(Event::Start(e))
                if e.local_name().as_ref() == b"Relationship"
                    && attr(&e, b"Id").as_deref() == Some(id) =>
            {
                return attr(&e, b"Target");
            }
            Ok(Event::Eof) | Err(_) => return None,
            _ => {}
        }
    }
}

/// The workbook's shared strings, which cells refer to by index.
fn shared_strings(xml: &str) -> Vec<String> {
    let mut reader = Reader::from_str(xml);
    let mut strings = Vec::new();
    let mut current = String::new();
    let mut in_text = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) if e.local_name().as_ref() == b"t" => in_text = true,
            Ok(Event::End(e)) => match e.local_name().as_ref() {
                b"t" => in_text = false,
                b"si" => strings.push(std::mem::take(&mut current)),
                _ => {}
            },
            Ok(Event::Text(t)) if in_text => current.push_str(&t.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(r)) if in_text => push_entity(&mut current, &r),
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    strings
}

/// A sheet as lines of cells separated by " | ", at most `limit` bytes:
/// shared strings repeat, so a small sheet can name one huge string many times.
fn sheet_text(xml: &str, shared: &[String], limit: usize) -> String {
    let mut reader = Reader::from_str(xml);
    let mut lines = Vec::new();
    let mut size = 0;
    let mut row: Vec<String> = Vec::new();
    let mut cell_type = String::new();
    let mut value = String::new();
    let mut in_value = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => match e.local_name().as_ref() {
                b"c" => {
                    cell_type = attr(&e, b"t").unwrap_or_default();
                    value.clear();
                }
                b"v" | b"t" => in_value = true,
                _ => {}
            },
            Ok(Event::End(e)) => match e.local_name().as_ref() {
                b"v" | b"t" => in_value = false,
                b"c" => {
                    let text = match cell_type.as_str() {
                        "s" => value
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|i| shared.get(i).cloned())
                            .unwrap_or_default(),
                        "b" => (if value.trim() == "1" { "TRUE" } else { "FALSE" }).to_string(),
                        _ => value.clone(),
                    };
                    if !text.trim().is_empty() {
                        size += text.trim().len() + 3;
                        row.push(text.trim().to_string());
                    }
                    if size > limit {
                        break;
                    }
                }
                b"row" => {
                    if !row.is_empty() {
                        let line = row.join(" | ");
                        size += line.len() + 1;
                        lines.push(line);
                        row.clear();
                    }
                    if lines.len() >= MAX_SHEET_ROWS || size > limit {
                        break;
                    }
                }
                _ => {}
            },
            Ok(Event::Text(t)) if in_value => value.push_str(&t.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(r)) if in_value => push_entity(&mut value, &r),
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    if !row.is_empty() {
        lines.push(row.join(" | "));
    }
    let mut text = lines.join("\n");
    if text.len() > limit {
        let mut cut = limit;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
    }
    text
}

/// Elements whose content is never body text (the title is taken separately).
const SKIPPED_ELEMENTS: &[&str] = &[
    "script", "style", "noscript", "svg", "template", "iframe", "title",
];
/// Elements that start a new line of text.
const BLOCK_ELEMENTS: &[&str] = &[
    "p",
    "div",
    "br",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "tr",
    "section",
    "article",
    "header",
    "footer",
    "ul",
    "ol",
    "table",
    "blockquote",
    "pre",
    "dt",
    "dd",
    "hr",
];

/// An HTML page's title and readable text, one block per line.
fn html_to_text(html: &str) -> (Option<String>, String) {
    let lower = html.to_ascii_lowercase();
    let title = lower.find("<title").and_then(|i| {
        let start = i + lower[i..].find('>')? + 1;
        let end = start + lower[start..].find("</title")?;
        let t = decode_entities(html[start..end].trim());
        (!t.is_empty()).then(|| t.split_whitespace().collect::<Vec<_>>().join(" "))
    });

    let mut text = String::new();
    let mut i = 0;
    while i < html.len() {
        let Some(open) = html[i..].find('<').map(|o| i + o) else {
            text.push_str(&html[i..]);
            break;
        };
        text.push_str(&html[i..open]);
        // Comments may contain '>' and tags.
        if html[open..].starts_with("<!--") {
            i = html[open..]
                .find("-->")
                .map_or(html.len(), |end| open + end + 3);
            continue;
        }
        let Some(close) = html[open..].find('>').map(|c| open + c) else {
            break;
        };
        let tag = &lower[open + 1..close];
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .collect();
        i = close + 1;
        if SKIPPED_ELEMENTS.contains(&name.as_str()) && !tag.starts_with('/') && !tag.ends_with('/')
        {
            let end_tag = format!("</{name}");
            i = lower[i..]
                .find(&end_tag)
                .and_then(|e| lower[i + e..].find('>').map(|c| i + e + c + 1))
                .unwrap_or(html.len());
        } else if BLOCK_ELEMENTS.contains(&name.as_str()) {
            text.push('\n');
        } else {
            text.push(' ');
        }
    }

    let body = decode_entities(&text)
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    (title, body)
}

/// Decodes the HTML entities that matter for reading text.
fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp..];
        let decoded = rest[1..]
            .find(';')
            .filter(|&end| end <= 10)
            .and_then(|end| {
                let entity = &rest[1..end + 1];
                let ch = match entity {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "nbsp" => Some(' '),
                    "mdash" => Some('—'),
                    "ndash" => Some('–'),
                    "hellip" => Some('…'),
                    "rsquo" => Some('\u{2019}'),
                    "lsquo" => Some('\u{2018}'),
                    "rdquo" => Some('\u{201D}'),
                    "ldquo" => Some('\u{201C}'),
                    _ => entity.strip_prefix('#').and_then(|n| {
                        let code = match n.strip_prefix(['x', 'X']) {
                            Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                            None => n.parse().ok()?,
                        };
                        char::from_u32(code)
                    }),
                };
                ch.map(|c| (c, end + 2))
            });
        match decoded {
            Some((c, len)) => {
                out.push(c);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

// Sized like transcript chunks, to fit the embedding model's window.
const CHUNK_WORDS: usize = crate::chunking::TARGET_CHUNK_TOKENS;
const OVERLAP_WORDS: usize = crate::chunking::OVERLAP_TOKENS;
/// Passages past this in one document are dropped; it keeps one huge file
/// from monopolising the search model.
const MAX_CHUNKS_PER_DOCUMENT: usize = 2_000;

/// Splits sections into overlapping passages of about `CHUNK_WORDS` words,
/// breaking between lines where possible. Passages never span sections, so
/// each keeps its page or slide.
pub fn chunk_sections(sections: &[Section]) -> Vec<crate::db::NewKnowledgeChunk> {
    let mut chunks = Vec::new();
    for section in sections {
        // Lines longer than a passage are cut into passage-sized pieces.
        let pieces: Vec<Vec<&str>> = section
            .text
            .lines()
            .map(|l| l.split_whitespace().collect::<Vec<_>>())
            .filter(|words| !words.is_empty())
            .flat_map(|words| {
                words
                    .chunks(CHUNK_WORDS)
                    .map(<[&str]>::to_vec)
                    .collect::<Vec<_>>()
            })
            .collect();

        let mut current: Vec<&Vec<&str>> = Vec::new();
        let mut words = 0;
        let mut flush = |current: &[&Vec<&str>]| {
            let text = current
                .iter()
                .map(|p| p.join(" "))
                .collect::<Vec<_>>()
                .join("\n");
            chunks.push(crate::db::NewKnowledgeChunk {
                locator: section.locator.clone(),
                text,
            });
        };
        for piece in &pieces {
            if words + piece.len() > CHUNK_WORDS && !current.is_empty() {
                flush(&current);
                // Carry the last few lines over so a passage cut mid-thought
                // still makes sense on its own.
                let mut keep = 0;
                let mut kept_words = 0;
                for p in current.iter().rev() {
                    if kept_words + p.len() > OVERLAP_WORDS {
                        break;
                    }
                    kept_words += p.len();
                    keep += 1;
                }
                current.drain(..current.len() - keep);
                words = kept_words;
            }
            current.push(piece);
            words += piece.len();
        }
        if !current.is_empty() {
            flush(&current);
        }
    }
    chunks.truncate(MAX_CHUNKS_PER_DOCUMENT);
    chunks
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn office_file(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            for (name, content) in parts {
                zip.start_file(*name, zip::write::SimpleFileOptions::default())
                    .unwrap();
                zip.write_all(content.as_bytes()).unwrap();
            }
            zip.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn recognises_supported_files() {
        assert_eq!(kind_for_path(Path::new("/a/Plan.PDF")), Some("pdf"));
        assert_eq!(kind_for_path(Path::new("notes.md")), Some("markdown"));
        assert_eq!(kind_for_path(Path::new("deck.pptx")), Some("pptx"));
        assert_eq!(kind_for_path(Path::new("link.webloc")), Some("bookmark"));
        assert_eq!(kind_for_path(Path::new("photo.jpg")), None);
        assert_eq!(kind_for_path(Path::new("Makefile")), None);
    }

    #[test]
    fn reads_word_documents() {
        let doc = office_file(&[(
            "word/document.xml",
            r#"<w:document xmlns:w="w"><w:body>
                <w:p><w:r><w:t>Launch plan</w:t></w:r></w:p>
                <w:p><w:r><w:t xml:space="preserve">Ship in </w:t></w:r><w:r><w:t>Q3 &amp; review</w:t></w:r></w:p>
            </w:body></w:document>"#,
        )]);
        let out = extract("docx", &doc).unwrap();
        assert_eq!(
            out.sections[0].text.trim(),
            "Launch plan\nShip in Q3 & review"
        );
    }

    #[test]
    fn reads_slides_in_order() {
        let deck = office_file(&[
            (
                "ppt/slides/slide10.xml",
                r#"<p:sld xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>Last</a:t></a:r></a:p></p:sld>"#,
            ),
            (
                "ppt/slides/slide2.xml",
                r#"<p:sld xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>"#,
            ),
        ]);
        let out = extract("pptx", &deck).unwrap();
        let slides: Vec<_> = out
            .sections
            .iter()
            .map(|s| (s.locator.clone().unwrap(), s.text.trim().to_string()))
            .collect();
        assert_eq!(
            slides,
            [
                ("Slide 2".to_string(), "Second".to_string()),
                ("Slide 10".to_string(), "Last".to_string())
            ]
        );
    }

    #[test]
    fn reads_spreadsheets_with_shared_strings() {
        let book = office_file(&[
            (
                "xl/workbook.xml",
                r#"<workbook xmlns:r="r"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
            ),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#,
            ),
            (
                "xl/sharedStrings.xml",
                r#"<sst><si><t>Team</t></si><si><t>Cost</t></si><si><t>Design</t></si></sst>"#,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><sheetData>
                    <row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row>
                    <row><c t="s"><v>2</v></c><c><v>1200</v></c><c t="inlineStr"><is><t>approved</t></is></c></row>
                </sheetData></worksheet>"#,
            ),
        ]);
        let out = extract("xlsx", &book).unwrap();
        assert_eq!(out.sections[0].locator.as_deref(), Some("Sheet: Budget"));
        assert_eq!(
            out.sections[0].text,
            "Team | Cost\nDesign | 1200 | approved"
        );
    }

    #[test]
    fn strips_html_to_readable_text() {
        let (title, text) = html_to_text(
            "<html><head><title>Pricing &amp; Plans</title><style>p{}</style>\
             <script>var x = '<p>';</script></head><body><!-- nav > here -->\
             <h1>Plans</h1><p>Team plan is &#36;12&nbsp;per seat.</p><ul><li>SSO</li></ul></body></html>",
        );
        assert_eq!(title.as_deref(), Some("Pricing & Plans"));
        assert_eq!(text, "Plans\nTeam plan is $12 per seat.\nSSO");
    }

    #[test]
    fn finds_bookmark_addresses() {
        assert_eq!(
            bookmark_url(b"[InternetShortcut]\r\nURL=https://example.com/spec\r\n"),
            Some("https://example.com/spec".into())
        );
        assert_eq!(
            bookmark_url(
                br#"<plist><dict><key>URL</key><string>https://example.com/?a=1&amp;b=2</string></dict></plist>"#
            ),
            Some("https://example.com/?a=1&b=2".into())
        );
        assert_eq!(bookmark_url(b"URL=file:///etc/passwd"), None);
    }

    #[test]
    fn takes_markdown_titles() {
        let out = extract("markdown", b"\xEF\xBB\xBF# Onboarding\n\nWelcome").unwrap();
        assert_eq!(out.title.as_deref(), Some("Onboarding"));
    }

    #[test]
    fn chunks_overlap_and_keep_their_page() {
        // 20-word lines: eight fill a passage, and one fits in the overlap.
        let line = |n: usize| {
            (0..20)
                .map(|i| format!("w{n}x{i}"))
                .collect::<Vec<_>>()
                .join(" ")
        };
        let text = (0..20).map(line).collect::<Vec<_>>().join("\n");
        let chunks = chunk_sections(&[Section {
            locator: Some("Page 4".into()),
            text,
        }]);
        assert!(chunks.len() > 1);
        assert!(chunks
            .iter()
            .all(|c| c.locator.as_deref() == Some("Page 4")));
        assert!(chunks
            .iter()
            .all(|c| c.text.split_whitespace().count() <= CHUNK_WORDS));
        // Each passage after the first repeats the end of the one before.
        let first_last_line = chunks[0].text.lines().last().unwrap();
        assert!(chunks[1].text.starts_with(first_last_line));
    }

    #[test]
    fn splits_lines_longer_than_a_passage() {
        let text = vec!["word"; CHUNK_WORDS * 2 + 5].join(" ");
        let chunks = chunk_sections(&[Section {
            locator: None,
            text,
        }]);
        assert_eq!(chunks.len(), 3);
    }

    #[test]
    fn rejects_office_files_that_inflate_past_the_budget() {
        let slide = " ".repeat(30 * 1024 * 1024);
        let file = office_file(&[
            ("ppt/slides/slide1.xml", &slide),
            ("ppt/slides/slide2.xml", &slide),
        ]);
        assert!(file.len() < 1024 * 1024);
        assert!(extract("pptx", &file).is_err());
    }

    #[test]
    fn reads_each_sheet_part_once() {
        let file = office_file(&[
            (
                "xl/workbook.xml",
                r#"<workbook><sheets><sheet name="A" r:id="rId1"/><sheet name="B" r:id="rId1"/><sheet name="C" r:id="rId1"/></sheets></workbook>"#,
            ),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><sheetData><row><c t="inlineStr"><is><t>hi</t></is></c></row></sheetData></worksheet>"#,
            ),
        ]);
        let doc = extract("xlsx", &file).unwrap();
        assert_eq!(doc.sections.len(), 1);
    }

    #[test]
    fn bounds_sheet_text_built_from_repeated_shared_strings() {
        let shared = vec!["x".repeat(1000)];
        let row = r#"<c t="s"><v>0</v></c>"#.repeat(100);
        let xml = format!("<sheetData><row>{row}</row><row>{row}</row></sheetData>");
        let text = sheet_text(&xml, &shared, 5_000);
        assert!(text.len() <= 5_000);
        assert!(!text.is_empty());
    }

    #[test]
    fn caps_text_over_all_sections() {
        let mut sections = (0..5)
            .map(|_| Section {
                locator: None,
                text: "é".repeat(10),
            })
            .collect::<Vec<_>>();
        cap_text(&mut sections, 45);
        assert_eq!(sections.len(), 3);
        assert_eq!(sections.iter().map(|s| s.text.len()).sum::<usize>(), 44);
    }
}
