import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useNavigate, useParams } from "react-router-dom";
import { listen } from "@tauri-apps/api/event";
import { ThemeProvider } from "@/hooks/useTheme";
import { LLMSelectionProvider } from "@/contexts/LLMSelectionContext";
import { Sidebar } from "@/components/Sidebar";
import { MeetingLibrary } from "@/pages/MeetingLibrary";
import { GlobalChatPanel } from "@/components/GlobalChatPanel";
import { useOpenRecordingEvent } from "@/hooks/useOpenRecordingEvent";
import { CompactModeProvider } from "@/contexts/CompactModeContext";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { CommandPalette } from "@/components/CommandPalette";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { RecordingCelebration } from "@/components/RecordingCelebration";
import { UpdateBanner } from "@/components/UpdateBanner";
import { Toaster } from "@/components/Toaster";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { ConnectorSignInDialog } from "@/components/ConnectorSignInDialog";
import { WhatsNewCard } from "@/components/WhatsNewCard";
import { markWhatsNewSeen } from "@/lib/whatsNew";
import { unlistenAll } from "@/lib/events";
import { getLayoutStyle, useLayoutStyle } from "@/lib/layoutStyle";
import { NotesLayout } from "@/notes/NotesLayout";
import { NotesHome } from "@/notes/NotesHome";

// The library is the first screen, so it ships in the main bundle. Every
// other page loads on demand; the ones usually opened next from the library
// are prefetched once the app is idle so their first visit doesn't wait.
const pageLoaders = {
  recording: () => import("@/pages/RecordingView").then((m) => ({ default: m.RecordingView })),
  meeting: () => import("@/pages/MeetingDetail").then((m) => ({ default: m.MeetingDetail })),
  insights: () => import("@/pages/InsightsDashboard").then((m) => ({ default: m.InsightsDashboard })),
  people: () => import("@/pages/PeoplePage").then((m) => ({ default: m.PeoplePage })),
  chat: () => import("@/pages/ChatPage").then((m) => ({ default: m.ChatPage })),
  knowledge: () => import("@/pages/KnowledgePage").then((m) => ({ default: m.KnowledgePage })),
  templates: () => import("@/pages/Templates").then((m) => ({ default: m.TemplatesPage })),
  settings: () => import("@/pages/Settings").then((m) => ({ default: m.SettingsPage })),
  help: () => import("@/pages/Help").then((m) => ({ default: m.HelpPage })),
  whatsNew: () => import("@/pages/WhatsNew").then((m) => ({ default: m.WhatsNewPage })),
  notesMeeting: () => import("@/notes/NotesMeeting").then((m) => ({ default: m.NotesMeeting })),
  notesRecording: () => import("@/notes/NotesRecording").then((m) => ({ default: m.NotesRecording })),
};
const RecordingView = lazy(pageLoaders.recording);
const MeetingDetail = lazy(pageLoaders.meeting);
const InsightsDashboard = lazy(pageLoaders.insights);
const PeoplePage = lazy(pageLoaders.people);
const ChatPage = lazy(pageLoaders.chat);
const KnowledgePage = lazy(pageLoaders.knowledge);
const TemplatesPage = lazy(pageLoaders.templates);
const SettingsPage = lazy(pageLoaders.settings);
const HelpPage = lazy(pageLoaders.help);
const WhatsNewPage = lazy(pageLoaders.whatsNew);
const NotesMeeting = lazy(pageLoaders.notesMeeting);
const NotesRecording = lazy(pageLoaders.notesRecording);
const NotesGrid = lazy(() => import("@/notes/NotesGrid").then((m) => ({ default: m.NotesGrid })));
const HomeBrief = lazy(() => import("@/notes/HomeBrief").then((m) => ({ default: m.HomeBrief })));
const Onboarding = lazy(() =>
  import("@/components/Onboarding").then((m) => ({ default: m.Onboarding })),
);

// Jumping straight from one meeting to another (⌘K, insight links) would
// otherwise reuse the page and its hooks, so a slow response or a half-made
// edit from the previous meeting could land on the new one.
function KeyedMeetingDetail() {
  const { id } = useParams<{ id: string }>();
  return <MeetingDetail key={id} />;
}

function usePrefetchPages() {
  useEffect(() => {
    const prefetch = () => {
      if (getLayoutStyle() === "notes") {
        pageLoaders.notesMeeting();
        pageLoaders.notesRecording();
      } else {
        pageLoaders.meeting();
        pageLoaders.recording();
      }
    };
    if ("requestIdleCallback" in window) {
      const handle = window.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(prefetch, 500);
    return () => clearTimeout(timer);
  }, []);
}

function useWhatsNewMenu() {
  const navigate = useNavigate();
  useEffect(() => {
    return unlistenAll(listen("menu-whats-new", () => navigate("/whats-new")));
  }, [navigate]);
}

function KeyedNotesMeeting() {
  const { id } = useParams<{ id: string }>();
  return <NotesMeeting key={id} />;
}

function Overlays({ chatPanel }: { chatPanel: boolean }) {
  return (
    <>
      {chatPanel && <GlobalChatPanel />}
      <CommandPalette />
      <ShortcutsHelp />
      <RecordingCelebration />
      <UpdateBanner />
      <WhatsNewCard />
      <UpgradeDialog />
      <ConnectorSignInDialog />
      <Toaster />
    </>
  );
}

// One shared layout route, so the sidebar, chat panel and palette stay
// mounted across navigation instead of remounting (and refetching) per page.
function Layout() {
  const [layoutStyle] = useLayoutStyle();
  useOpenRecordingEvent();
  useGlobalShortcuts();
  usePrefetchPages();
  useWhatsNewMenu();

  if (layoutStyle === "notes") return <NotesLayout overlays={<Overlays chatPanel={false} />} />;

  return (
    <div className="flex h-full bg-background text-foreground">
      <Sidebar />
      <main className="@container/main relative flex min-w-0 flex-1 flex-col overflow-hidden pt-8">
        <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-8" />
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      <Overlays chatPanel />
    </div>
  );
}

function App() {
  const [layoutStyle] = useLayoutStyle();
  const notes = layoutStyle === "notes";
  const [onboarded, setOnboarded] = useState(
    () => localStorage.getItem("onboarding_complete") === "true"
  );

  if (!onboarded) {
    return (
      <ThemeProvider>
        <Suspense fallback={null}>
          <Onboarding
            onComplete={() => {
              // A new install has nothing to catch up on.
              markWhatsNewSeen();
              setOnboarded(true);
            }}
          />
        </Suspense>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <CompactModeProvider>
      <LLMSelectionProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={notes ? <NotesHome /> : <MeetingLibrary />} />
            <Route path="/insights" element={<InsightsDashboard />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/recording" element={notes ? <NotesRecording /> : <RecordingView />} />
            <Route path="/meeting/:id" element={notes ? <KeyedNotesMeeting /> : <KeyedMeetingDetail />} />
            <Route path="/today" element={notes ? <NotesHome /> : <Navigate to="/" replace />} />
            <Route path="/grid" element={notes ? <NotesGrid /> : <Navigate to="/" replace />} />
            <Route path="/upcoming/:id" element={notes ? <HomeBrief /> : <Navigate to="/" replace />} />
            <Route path="/templates" element={<TemplatesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/whats-new" element={<WhatsNewPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
      </LLMSelectionProvider>
      </CompactModeProvider>
    </ThemeProvider>
  );
}

export default App;
