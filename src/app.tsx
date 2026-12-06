import { useEffect, useState } from "react";
import { HomeShell } from "@/components/home-shell";
import { PhoneEntryScreen } from "@/components/phone-entry-screen";
import { PhoneVerifyScreen } from "@/components/phone-verify-screen";
import { useDesktopControl } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { SignInScreen } from "@/components/sign-in-screen";
import { useAuth } from "@/hooks/use-auth";
import { useCallSession } from "@/hooks/use-call-session";
import { usePlanAnnouncer } from "@/hooks/use-plan-announcer";
import { PlanReadyPrompt } from "@/components/shell/plan-ready-prompt";

export default function App({
  showWorkspaceFeatures: workspaceRequested = false,
}: {
  showWorkspaceFeatures?: boolean;
}) {
  const auth = useAuth();
  const showWorkspaceFeatures =
    workspaceRequested && auth.auth.requires_phone !== false;
  const workspaceEnabled = showWorkspaceFeatures && auth.auth.signed_in;
  const callSession = useCallSession(workspaceEnabled);

  const context = useDesktopControl(auth.auth.signed_in);
  const activeTab = context.page;
  const setActiveTab = desktopStore.navigate.bind(desktopStore);
  const [verifySkippedFor, setVerifySkippedFor] = useState<string | null>(null);

  const {
    auth: authState,
    authLoading,
    authBusy,
    authError,
    googleSignIn,
    signOut,
    linkPhone,
    phoneJustLinked,
    startPhoneVerification,
    confirmPhoneVerification,
  } = auth;
  const {
    callState,
    isActive,
    isBusy,
    isSpeaking,
    isVoxSpeaking,
    micLevel,
    callError,
    toggleCall,
    endCall,
  } = callSession;

  const announcer = usePlanAnnouncer(workspaceEnabled, {
    isActive,
    isSpeaking,
    isVoxSpeaking,
    startCall: toggleCall,
  });

  useEffect(() => {
    if (!showWorkspaceFeatures) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Enter" &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,[contenteditable=true]")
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

  const requiresPhone = authState.requires_phone !== false;
  if (requiresPhone && !authState.has_phone) {
    return (
      <PhoneEntryScreen
        busy={authBusy}
        error={authError}
        onSubmit={(phoneNumber) => void linkPhone(phoneNumber)}
      />
    );
  }

  const showVerification =
    requiresPhone && !authState.phone_verified && verifySkippedFor !== authState.user_id;

  return (
    <main
      className="relative h-full w-full overflow-hidden bg-background"
      tabIndex={0}
    >
      <div
        className="h-full"
        inert={showVerification}
        aria-hidden={showVerification || undefined}
      >
        <HomeShell
          activeTab={activeTab}
          showWorkspaceFeatures={showWorkspaceFeatures}
          onTabChange={setActiveTab}
          accountId={authState.user_id ?? ""}
          accountLabel={authState.email ?? authState.user_id ?? "Signed in"}
          userName={
            authState.user_name ??
            (authState.email ? authState.email.replace(/@.*/, "") : "User")
          }
          avatarUrl={authState.avatar_url ?? null}
          onSignOut={() => void signOut()}
          isActive={isActive}
          voxSpeaking={isVoxSpeaking}
          micLevel={micLevel}
          callState={callState}
          callError={callError}
          onToggleCall={() => void toggleCall()}
          collections={[]}
        />
        {showWorkspaceFeatures && (
          <PlanReadyPrompt
            plan={announcer.prompt}
            onTellMe={announcer.tellMe}
            onView={announcer.view}
            onDismiss={announcer.dismiss}
          />
        )}
      </div>
      {showVerification && (
        <div className="absolute inset-0 z-50">
          <PhoneVerifyScreen
            autoSend={phoneJustLinked}
            onSend={startPhoneVerification}
            onConfirm={confirmPhoneVerification}
            onSkip={() => setVerifySkippedFor(authState.user_id)}
          />
        </div>
      )}
    </main>
  );
}
