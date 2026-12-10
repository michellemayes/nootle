import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { REFERRAL_DISCOUNT_PERCENT } from "@/lib/account/plans";
import { validReferralCode } from "@/lib/referral-offer";

export const alt = `${REFERRAL_DISCOUNT_PERCENT}% off Nootle Pro, from a friend`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const file = (...path: string[]) => readFile(join(process.cwd(), ...path));
const png = async (path: string) => `data:image/png;base64,${(await file("public", path)).toString("base64")}`;

/** The link preview for an invite: the friend's discount, with the app beside it. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const [valid, icon, shot, bold, medium] = await Promise.all([
    validReferralCode((await params).code),
    png("nootle-icon.png"),
    png("screenshots/meeting-dark.png"),
    file("assets", "fonts", "Outfit-ExtraBold.ttf"),
    file("assets", "fonts", "Outfit-Medium.ttf"),
  ]);
  const [top, bottom] = valid ? [`${REFERRAL_DISCOUNT_PERCENT}% off`, "Nootle Pro"] : ["No bot.", "Just notes."];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          overflow: "hidden",
          background: "radial-gradient(70% 90% at 85% 0%, #5b21b6 0%, #1a0b33 55%, #0d0a14 100%)",
          color: "#fff",
          fontFamily: "Outfit",
          fontWeight: 500,
        }}
      >
        <img
          src={shot}
          alt=""
          width={780}
          height={517}
          style={{ position: "absolute", left: 590, top: 92, transform: "rotate(-3deg)" }}
        />
        <div style={{ display: "flex", flexDirection: "column", padding: "60px 0 60px 72px", width: 600 }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <img src={icon} alt="" width={56} height={56} style={{ borderRadius: 14, marginRight: 16 }} />
            <div style={{ display: "flex", fontSize: 38, fontWeight: 800 }}>Nootle</div>
          </div>
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              marginTop: 52,
              padding: "8px 22px",
              borderRadius: 999,
              border: "2px solid rgba(167,139,250,0.6)",
              background: "rgba(139,92,246,0.22)",
              fontSize: 26,
              opacity: valid ? 1 : 0,
            }}
          >
            A friend invited you
          </div>
          <div style={{ display: "flex", marginTop: 20, fontSize: 96, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>
            {top}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 96,
              fontWeight: 800,
              letterSpacing: -3,
              lineHeight: 1.05,
              color: "#c4b5fd",
            }}
          >
            {bottom}
          </div>
          <svg width="300" height="28" viewBox="0 0 300 28" style={{ marginTop: 14 }}>
            <path
              d="M4 14 Q 22 0 40 14 T 76 14 T 112 14 T 148 14 T 184 14 T 220 14 T 256 14 T 292 14"
              fill="none"
              stroke="#a78bfa"
              strokeWidth="8"
              strokeLinecap="round"
            />
          </svg>
          <div style={{ display: "flex", marginTop: "auto", fontSize: 30, color: "rgba(237,233,254,0.8)" }}>
            Free, open-source AI notes for Mac
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Outfit", data: bold, weight: 800, style: "normal" },
        { name: "Outfit", data: medium, weight: 500, style: "normal" },
      ],
    },
  );
}
