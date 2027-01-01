import { SidebarTrigger } from "@/components/ui/sidebar";
import { Actions } from "./kram";
import { PermissionSetup } from "./permission-setup";
import { Stamp, Wallet, CalendarClock, LogOut, Phone } from "lucide-react";
import { useWidgets } from "@/features/home/surface";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "radix-ui";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ThemePicker } from "./shell/theme-picker";
import { IconTile } from "@/components/ui/icon-tile";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { PhoneIdentityLink } from "@/components/setup/phone-identity-link";
import { AccentPicker } from "./shell/accent-picker";
import { useAppUpdate } from "@/hooks/use-app-update";
import "./settings.css";

function DesktopUpdates() {
  const update = useAppUpdate();
  return (
    <section aria-labelledby="settings-updates">
      <h2 id="settings-updates" className="vox-section-title">
        Software updates
      </h2>
      <div className="settings-row settings-accent">
        <div>
          <h3>Vox Desktop{update.version && ` · v${update.version}`}</h3>
          <p role="status">{update.message}</p>
        </div>
        <Button
          size="sm"
          variant="glass"
          disabled={update.busy}
          onClick={update.action}
        >
          {update.label}
        </Button>
      </div>
    </section>
  );
}

export function UserSettingsPage({
  accountId,
  accountLabel,
  userName,
  avatarUrl,
  usesSupabase,
  showHomeWidgets,
  onSignOut,
}: {
  accountId: string;
  accountLabel: string;
  userName?: string | null;
  avatarUrl?: string | null;
  usesSupabase: boolean;
  showHomeWidgets: boolean;
  onSignOut: () => void;
}) {
  const name = userName || accountLabel;

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return (
    <Tabs defaultValue="general" asChild>
      <PageContainer aria-label="Settings" className="gap-0">
        <PageHeader className="flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="md:hidden" />
            <h1 className="vox-page-title">Settings</h1>
          </div>
          <TabsList aria-label="Settings sections" className="no-drag">
            <TabsTrigger value="general">General</TabsTrigger>
            {showHomeWidgets && <TabsTrigger value="home">Home</TabsTrigger>}
            <TabsTrigger value="actions">Actions</TabsTrigger>
          </TabsList>
        </PageHeader>
        <PageBody className="settings-body no-drag">
          <TabsContent value="actions" className="settings-content">
            <Actions settings account={accountId} />
          </TabsContent>
          <TabsContent value="general" className="settings-content">
            <section aria-labelledby="settings-appearance">
              <h2 id="settings-appearance" className="vox-section-title">
                Appearance
              </h2>
              <ThemePicker />
              <div className="settings-row settings-accent">
                <div>
                  <h3>Accent color</h3>
                  <p>Changes the Vox orb, controls and highlights.</p>
                </div>
                <AccentPicker />
              </div>
            </section>
            <PermissionSetup />
            <DesktopUpdates />
            <section aria-labelledby="settings-account">
              <h2 id="settings-account" className="vox-section-title">
                Account
              </h2>
              <div className="settings-row settings-profile">
                <Avatar className="size-10 shrink-0">
                  {avatarUrl && (
                    <AvatarImage
                      src={avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <AvatarFallback className="bg-selected text-action">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <h3 className="wrap-anywhere">{name}</h3>
                  {name !== accountLabel && (
                    <p className="wrap-anywhere">{accountLabel}</p>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={onSignOut}>
                  <LogOut aria-hidden />
                  Sign out
                </Button>
              </div>
              {usesSupabase && (
                <section
                  aria-labelledby="settings-phone"
                  className="settings-row settings-phone"
                >
                  <IconTile className="size-10 rounded-full">
                    <Phone aria-hidden />
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <h3 id="settings-phone">Phone number</h3>
                    <PhoneIdentityLink inline />
                  </div>
                </section>
              )}
            </section>
          </TabsContent>
          {showHomeWidgets && (
            <TabsContent value="home" className="settings-content">
              <WidgetSettings accountId={accountId} />
            </TabsContent>
          )}
        </PageBody>
      </PageContainer>
    </Tabs>
  );
}

function WidgetSettings({ accountId }: { accountId: string }) {
  const { spending, meetings, kram, save } = useWidgets(accountId);
  return (
    <section aria-labelledby="widget-title">
      <h2 id="widget-title" className="vox-section-title">
        Home widgets
      </h2>
      <p className="text-muted-foreground">
        Choose what appears on Home on this Mac. Totals update when data changes
        and refresh every hour.
      </p>
      <div className="settings-widgets">
        {(
          [
            ["kram", Stamp, "Actions", "Record an action you’ve set up.", kram],
            [
              "spending",
              Wallet,
              "Spent today",
              "Posted debits from connected accounts.",
              spending,
            ],
            [
              "meetings",
              CalendarClock,
              "Meeting time today",
              "Time in recorded meetings since midnight.",
              meetings,
            ],
          ] as const
        ).map(([key, Icon, name, description, checked]) => (
          <div key={key} className="widget-option" data-enabled={checked}>
            <div className="settings-row justify-between">
              <Icon aria-hidden className="size-5" />
              <Switch.Root
                className="settings-switch"
                aria-label={name}
                checked={checked}
                onCheckedChange={(value) =>
                  save({ spending, meetings, kram, [key]: value })
                }
              >
                <Switch.Thumb />
              </Switch.Root>
            </div>
            <h3>{name}</h3>
            <p className="text-muted-foreground text-xs">{description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
