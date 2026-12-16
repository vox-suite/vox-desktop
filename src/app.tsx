import { useCallback, useEffect, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";
import { PhoneIdentityLink } from "@/components/setup/phone-identity-link";
import { Button } from "@/components/ui/button";
import type { ShellTab } from "@/components/shell/shell-tabs";
import { HomeShell } from "@/components/home-shell";
import { PhoneEntryScreen } from "@/components/phone-entry-screen";
import { useDesktopControl } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { SignInScreen } from "@/components/sign-in-screen";
import { useAuth } from "@/hooks/use-auth";
import { useCallSession } from "@/hooks/use-call-session";

export default function App({
  showWorkspaceFeatures: workspaceRequested = false,
}: {
  showWorkspaceFeatures?: boolean;
}) {
  const auth = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [verifiedAccount, setVerifiedAccount] = useState<string>();
  const accountId = auth.auth.user_id;
  const supabase = auth.auth.requires_phone === false;
  const verified = Boolean(accountId && verifiedAccount === accountId);
  const onVerified = useCallback(() => {
    if (accountId) setVerifiedAccount(accountId);
  }, [accountId]);
  const phoneReady = supabase ? verified : auth.auth.has_phone;
  const showWorkspaceFeatures = workspaceRequested && phoneReady;
  const workspaceEnabled = showWorkspaceFeatures && auth.auth.signed_in;
  const callSession = useCallSession(workspaceEnabled);

  const context = useDesktopControl(auth.auth.signed_in && phoneReady);
  const activeTab = settingsOpen ? "settings" : context.page;
  function setActiveTab(tab: ShellTab) {
    setSettingsOpen(tab === "settings");
    if (tab !== "settings") desktopStore.navigate(tab);
  }

  const {
    auth: authState,
    authLoading,
    authBusy,
    authError,
    googleSignIn,
    signOut,
    linkPhone,
  } = auth;
  const {
    callState,
    isActive,
    isBusy,
    isVoxSpeaking,
    micLevel,
    callError,
    toggleCall,
    endCall,
  } = callSession;

  useEffect(() => {
    if (!showWorkspaceFeatures) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (
        e.key === "Enter" &&
        !(
          e.target instanceof Element &&
          e.target.closest(
            "input,textarea,button,select,a,[role=button],[role=menuitem],[role=dialog],[contenteditable=true]",
          )
        ) &&
        authState.signed_in &&
        activeTab === "agent" &&
        !isActive &&
        !isBusy
      ) {
        void toggleCall();
      } else if (e.key === "Escape") {
        if (activeTab !== "agent") setActiveTab("agent");
        else if (isActive || callState === "connecting") void endCall();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers use latest state via closure refresh
  }, [
    showWorkspaceFeatures,
    authState.signed_in,
    activeTab,
    isActive,
    isBusy,
    callState,
  ]);

  async function handleGoogleSignIn() {
    await googleSignIn();
  }

  if (authLoading) {
    return (
      <main
        className="relative h-full w-full overflow-hidden bg-background"
        tabIndex={0}
      />
    );
  }

  if (!authState.signed_in) {
    return (
      <SignInScreen
        busy={authBusy}
        error={authError}
        onSignIn={() => void handleGoogleSignIn()}
      />
    );
  }

  if (supabase && !verified) {
    return (
      <AuthLayout
        title="Verify your phone number"
        badge="Desktop"
        description="Use the number you’ll call Vox from."
      >
        <PhoneIdentityLink key={accountId} onVerified={onVerified} />
        <Button variant="ghost" onClick={() => void signOut()}>
          Sign out
        </Button>
      </AuthLayout>
    );
  }

  if (!phoneReady) {
    return (
      <PhoneEntryScreen
        busy={authBusy}
        error={authError}
        onSubmit={(phoneNumber) => void linkPhone(phoneNumber)}
      />
    );
  }

  return (
    <main
      className="relative h-full w-full overflow-hidden bg-background"
      tabIndex={0}
    >
      <HomeShell
        key={authState.user_id ?? authState.email}
        activeTab={activeTab}
        showWorkspaceFeatures={showWorkspaceFeatures}
        onTabChange={setActiveTab}
        accountId={authState.user_id ?? ""}
        usesSupabase={supabase}
        accountLabel={authState.email ?? authState.user_id ?? "Signed in"}
        userName={
          authState.user_name ??
          (authState.email ? authState.email.replace(/@.*/, "") : "User")
        }
        avatarUrl={authState.avatar_url ?? null}
        onSignOut={() => {
          setVerifiedAccount(undefined);
          setSettingsOpen(false);
          void signOut();
        }}
        isActive={isActive}
        voxSpeaking={isVoxSpeaking}
        micLevel={micLevel}
        callState={callState}
        callError={callError}
        onToggleCall={() => void toggleCall()}
        collections={[]}
      />
    </main>
  );
}
