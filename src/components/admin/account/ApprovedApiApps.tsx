import {useState, type FormEvent} from "react";
import type {ApprovedApiApp} from "@/shared/ApiApps";
import {OAUTH_SCOPES, OAUTH_SCOPE_DESCRIPTIONS} from "@/shared/OAuth";
import {adminUrl, browserAdminPath} from "@/shared/AdminPath";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardHeader, CardTitle, CardDescription} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {Checkbox} from "@/components/ui/checkbox";
import {Label} from "@/components/ui/label";

const emptyApp = (): ApprovedApiApp => ({clientId: "", name: "", type: "native", redirectUris: [], scopes: [OAUTH_SCOPES.READ, OAUTH_SCOPES.OFFLINE], enabled: false});

export default function ApprovedApiApps({initialApps}: {initialApps: ApprovedApiApp[]}) {
  const [apps, setApps] = useState(initialApps);
  const [editing, setEditing] = useState<ApprovedApiApp | null>(null);
  const [creating, setCreating] = useState(false);
  const [callbacks, setCallbacks] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function edit(app: ApprovedApiApp, isNew = false) {
    setEditing({...app, scopes: [...app.scopes]}); setCreating(isNew);
    setCallbacks(app.redirectUris.join("\n")); setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(adminUrl("ajax/account/api-apps", browserAdminPath()), {
        method: creating ? "POST" : "PUT", headers: {"content-type": "application/json"},
        body: JSON.stringify({...editing, redirectUris: callbacks.split(/\r?\n/u).map(x => x.trim()).filter(Boolean)}),
      });
      const data = await response.json() as {app?: ApprovedApiApp; error?: string};
      if (!response.ok || !data.app) throw new Error(data.error ?? "Could not save this app.");
      const app = data.app;
      setApps(current => [...current.filter(x => x.clientId !== app.clientId), app].sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(null);
    } catch (cause) {setError(cause instanceof Error ? cause.message : "Could not save this app.");}
    finally {setBusy(false);}
  }
  return <section id="approved-api-apps" className="scroll-mt-6">
    <Card>
      <CardHeader><CardTitle>Approved API apps</CardTitle><CardDescription>Choose which apps may connect to this instance. Each person still signs in and approves access. MCP registration is managed separately.</CardDescription></CardHeader>
      <CardContent className="grid gap-5">
        <ul className="divide-y">{apps.map(app => <li className="flex flex-wrap items-center justify-between gap-3 py-3" key={app.clientId}>
          <div><p className="font-medium">{app.name}</p><p className="text-sm text-muted-foreground">{app.clientId} · {app.enabled ? "Enabled" : "Disabled"}</p></div>
          <Button type="button" variant="outline" disabled={busy} onClick={() => edit(app)}>Edit</Button>
        </li>)}</ul>
        {!editing && <Button className="justify-self-start" type="button" onClick={() => edit(emptyApp(), true)}>Add app</Button>}
        {editing && <form className="grid gap-4 rounded-xl border p-4" onSubmit={save}>
          <h3 className="font-medium">{creating ? "Add API app" : `Edit ${editing.name}`}</h3>
          <div className="grid gap-2"><Label htmlFor="api-app-id">Client ID</Label><Input id="api-app-id" value={editing.clientId} readOnly={!creating} required maxLength={128} onChange={event => setEditing({...editing, clientId: event.target.value})} /></div>
          <div className="grid gap-2"><Label htmlFor="api-app-name">App name</Label><Input id="api-app-name" value={editing.name} required maxLength={80} onChange={event => setEditing({...editing, name: event.target.value})} /></div>
          <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">App type</legend><div className="flex flex-wrap gap-2">{([['native', 'Installed app'], ['user-agent-based', 'Browser app or extension']] as const).map(([type, label]) => <Button type="button" key={type} aria-pressed={editing.type === type} variant={editing.type === type ? "default" : "outline"} onClick={() => setEditing({...editing, type})}>{label}</Button>)}</div></fieldset>
          <div className="grid gap-2"><Label htmlFor="api-app-callbacks">Exact callback URLs, one per line</Label><Textarea id="api-app-callbacks" rows={4} value={callbacks} onChange={event => setCallbacks(event.target.value)} /><p className="text-sm text-muted-foreground">Use the URLs supplied by the app developer. A shared app may have several callbacks. Wildcards are not allowed.</p></div>
          <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">Maximum permissions</legend>{Object.values(OAUTH_SCOPES).map(scope => <div className="flex items-center gap-2" key={scope}><Checkbox id={`api-app-${scope}`} checked={editing.scopes.includes(scope)} onCheckedChange={checked => setEditing({...editing, scopes: checked ? [...editing.scopes, scope] : editing.scopes.filter(x => x !== scope)})} /><Label htmlFor={`api-app-${scope}`}>{OAUTH_SCOPE_DESCRIPTIONS[scope]}</Label></div>)}</fieldset>
          <div className="flex items-center gap-2"><Checkbox id="api-app-enabled" checked={editing.enabled} onCheckedChange={checked => setEditing({...editing, enabled: checked})} /><Label htmlFor="api-app-enabled">Allow this app to connect to the API</Label></div>
          <p className="text-sm text-muted-foreground">Saving changes disconnects this app’s current API sessions. Users can reconnect after you enable it.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save app"}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button></div>
        </form>}
      </CardContent>
    </Card>
  </section>;
}
