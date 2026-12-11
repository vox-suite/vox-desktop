import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { AgentIdentityEditor } from "@/components/setup/agent-identity-editor";
import { PhoneIdentityLink } from "@/components/setup/phone-identity-link";

export function UserSettingsPage({
  accountLabel,
  userName,
  avatarUrl,
  usesSupabase,
  onSignOut,
}: {
  accountLabel: string;
  userName?: string | null;
  avatarUrl?: string | null;
  usesSupabase: boolean;
  onSignOut: () => void;
}) {
  const name = userName || accountLabel;

  return (
    <PageContainer aria-label="Settings">
      <PageHeader className="h-16 px-6">
        <h1 className="text-base font-semibold">Settings</h1>
      </PageHeader>
      <PageBody className="overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-6">
          <section
            aria-label="Account"
            className="rounded-xl border bg-card p-5"
          >
            <h2 className="mb-4 font-medium">Account</h2>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar className="size-10">
                {avatarUrl && (
                  <AvatarImage
                    src={avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                )}
                <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-medium">{name}</p>
                {name !== accountLabel && (
                  <p className="break-all text-sm text-muted-foreground">
                    {accountLabel}
                  </p>
                )}
              </div>
              <Button variant="outline" onClick={onSignOut}>
                Sign out
              </Button>
            </div>
          </section>
          {usesSupabase && (
            <>
              <section
                aria-label="Phone number"
                className="space-y-2 rounded-xl border bg-card p-5"
              >
                <h2 className="font-medium">Phone number</h2>
                <PhoneIdentityLink inline />
              </section>
              <section
                aria-label="Agent identity"
                className="space-y-3 rounded-xl border bg-card p-5"
              >
                <h2 className="font-medium">Agent identity</h2>
                <AgentIdentityEditor showPhoneSettings={false} />
              </section>
            </>
          )}
        </div>
      </PageBody>
    </PageContainer>
  );
}
