---
title: Domains and authentication
description: Add a custom hostname and protect the Admin dashboard with built-in login or Cloudflare Access.
---

The public hostname and dashboard authentication solve different problems. A
custom domain gives the site a memorable address. Authentication protects who
can open the Admin dashboard.

| Goal | Use |
| --- | --- |
| Give the site your own web address | `npx @microfeed/cli manage domain` |
| Use microfeed’s email-and-password login | `npx @microfeed/cli manage auth setup` |
| Add an authenticator app to password login | [Set up optional two-factor authentication](#optional-two-factor-authentication) |
| Sign in after losing your phone | [Use a recovery code or reset two-factor authentication](#lost-your-authenticator) |
| Change a known password or sign-in email | **Account settings** in the dashboard |
| Recover a forgotten password or change the dashboard path | `npx @microfeed/cli manage auth <action>` |
| Add Cloudflare’s identity screen in front of the dashboard | `npx @microfeed/cli manage access` |

## Add or inspect a custom domain

From any folder, run:

```console
npx @microfeed/cli manage domain
```

Follow the prompts for the exact saved instance and hostname. A hostname is the
domain name without `https://` or a path, such as `feed.example.com`. The command
checks the relationship between the Worker, Cloudflare zone, and desired route.
If Cloudflare still needs DNS or certificate time, wait and run the command
again rather than creating unrelated records by guesswork.

Afterward, open the public site, RSS feed, JSON feed, and dashboard at the new
hostname.

## Built-in login

Built-in login stores an administrator email and password verifier in the
microfeed database.

### Dashboard browser protections

The dashboard and authentication endpoints send browser security headers that
block external framing, disable content-type guessing, and keep their URLs out
of outgoing referrers. Their Content Security Policy restricts base URLs,
embedded objects, and form destinations. This baseline policy preserves Astro
navigation and inline hydration; it does not replace HTML sanitization or block
all inline scripts. Theme previews retain their sandbox policy and can be
framed only by the same site. Public themes keep their own rendering behavior.

Keep microfeed updated to receive authentication fixes. The Better Auth 1.7
upgrade applies a database migration through the normal deployment command.
It preserves administrator accounts, passkeys, browser sessions, and issued app
credentials. An app connection that was still in the middle of authorization
must restart that connection after the upgrade.

### Enable built-in login

On the computer where you installed microfeed, open the microfeed project
folder in a terminal. If you do not know the saved name for your site, list the
available sites first:

```console
npx @microfeed/cli manage instances
```

Then run this command, replacing `<instance-name>` with the name shown above:

```console
npx @microfeed/cli manage auth setup --instance <instance-name>
```

Check the site and dashboard shown by the command, then follow its prompts. For
a deployed site, it opens or prints a private, one-time page where you create
the administrator password.

The setup command automatically redeploys microfeed when enabling built-in
login requires a configuration change. If built-in login is already enabled,
it skips the redeploy. You do not need to run `npx @microfeed/cli manage deploy` separately.
After setup, verify the result:

```console
npx @microfeed/cli manage status --instance <instance-name>
```

You can also ask an AI coding agent that has access to your microfeed project:

> Enable built-in login for my microfeed site and verify it. If more than one
> site is saved, ask me which one.

The agent can run the setup command and any required redeploy. You must complete
Cloudflare browser authorization and create the password in the private browser
page yourself. Never paste the password or private page URL into a conversation.

If you are signed in and know the current password, use **Account settings**
for routine email or password changes. Use `npx @microfeed/cli manage auth` for
forgotten-password recovery, dashboard-path changes, or
disabling the built-in login. Always include an action:

```console
npx @microfeed/cli manage auth reset-password
npx @microfeed/cli manage auth change-email
npx @microfeed/cli manage auth change-path
npx @microfeed/cli manage auth disable
```

Running `npx @microfeed/cli manage auth` by itself only prints help. Password creation and
reset use a private browser page; do not paste the password or private URL into
the terminal or a conversation.

## Change your built-in login

Sign in to the protected dashboard, open the avatar menu in the top-right
corner, and select **Account settings**. The **Login & identity** section shows
the current built-in login email and provides **Change password** and **Change
email** buttons.

### Change the current password

1. Select **Change password** in the built-in login box.
2. In the dialog, enter the current password, a new password of at least 12
   characters, and the new password again.
3. Select **Change password**.

The current browser remains signed in and microfeed CLI connections stay
authorized. Every other built-in dashboard session is signed out. Cloudflare
Access sessions, when present, remain managed separately by Cloudflare.

### Change the sign-in email

1. Select **Change email** in the built-in login box.
2. In the dialog, enter the new email and the current password.
3. Select **Change email**.

Every built-in dashboard session, including the current browser, is signed
out. Sign in again with the new email. microfeed CLI connections stay
authorized, and a separate Cloudflare Access identity does not change.

### Optional two-factor authentication

You can keep signing in with your password alone. New sites start with
two-factor authentication (2FA) off, and upgrades keep your current choice.
2FA applies to microfeed’s built-in password login. It leaves passkey sign-in
and Cloudflare Access unchanged.

1. Open **Account settings → Two-factor authentication** and choose
   **Set up authenticator**. Confirm your current password.
2. Scan the QR code in Google Authenticator or another app that supports
   time-based one-time passwords (TOTP). On the same device, you can enter
   the **Setup key** manually. Keep both the QR code and key private.
3. Enter the six-digit code from the app and choose **Verify and enable**
   within 10 minutes. Until you confirm, you can cancel and keep signing in
   with just your password.
4. Save the 10 recovery codes somewhere safe and separate from your phone.
   Each works once. You can use **Copy codes** before closing the dialog.

Your existing sessions stay signed in. Every new password login asks for a
code, even on a browser you used before. If you just used the current code,
wait for the app to show a new one. When connecting an app, complete this step
on your microfeed sign-in page before reviewing its permissions.

Return to **Two-factor authentication** to manage your setup. Confirm your
password and, if asked, enter a current authenticator or recovery code.

- **Change authenticator** lets you set up a new phone. The original app
  works until you verify the new one. Save the new recovery codes.
- **Get new recovery codes** replaces the entire previous set.
- **Turn off** removes your authenticator and recovery codes. You can sign in
  with your password alone and opt in again later.

### Lost your authenticator?

After entering your password, choose **Use a recovery code** and enter one
saved code. This signs you in and keeps 2FA on. Go directly to **Account
settings** to change your authenticator, even if you used your last code.

If you also lost your recovery codes, an operator with access to the saved
instance can run the [emergency reset](/manage-cli/#emergency-two-factor-reset).
Confirm the exact site and environment first. This restores password-only
login and signs out all dashboard sessions. Reconnect apps, the content CLI
and MCP clients afterward. Your password, passkeys and site API keys stay valid.

### Recover a forgotten password

The dashboard dialogs require the current password. If you cannot sign in or
do not know it, run this from any folder:

```console
npx @microfeed/cli manage auth reset-password --instance <instance-name>
```

For a deployed site, the command opens or prints a private, single-use browser
link. For a local site, it securely prompts for the replacement password.
Completing recovery signs out all built-in dashboard sessions and revokes the
owner's app authorizations and credentials. Your 2FA setting stays in place.
If you enabled 2FA, sign in with the new password and a code. If you also
lost the authenticator, follow [the recovery steps](#lost-your-authenticator).

If you know your current password, change it in **Account settings**.

## Optional Cloudflare Access

Cloudflare Access can add an outer identity layer in front of the dashboard:

```console
npx @microfeed/cli manage access
```

The dashboard can have built-in login, Access, or both. When both are enabled,
sign-out clears the built-in session and routes through the Cloudflare Access
logout flow.

:::caution
Do not disable the final authentication layer on a public production dashboard
unless you deliberately accept that anyone who finds its address can manage the
site.
:::

Verify with `npx @microfeed/cli manage status`, then test sign-in and sign-out in a private
browser window.

## Review account security

Open **Account settings** from the avatar menu in a protected dashboard. The
page keeps owner-specific security controls separate from site-wide settings:

- **Login & identity** changes the built-in email or password and shows a
  Cloudflare Access identity separately when one is present.
- [**Two-factor authentication**](#optional-two-factor-authentication) lets
  you add an authenticator app to password login and manage recovery codes.
- **Passkeys** adds, renames, or removes passkeys for the current site address.
  If that address changes, use your password and, if enabled, your second
  factor to sign in and add a new passkey.
- **Active sessions** reviews built-in dashboard sessions and signs out other
  browsers. Cloudflare Access sessions remain managed in Cloudflare Zero Trust.
- **App access** requires built-in login. Review permissions and last use for
  [approved API apps](/api/local-clients/), [MCP clients](/automation/mcp/),
  and each computer connected through the microfeed CLI. Select **Revoke**
  for one connection or **Revoke all connections** for the whole application.

Account settings are unavailable when the dashboard has no built-in login or
Cloudflare Access identity. Initial password setup and emergency account recovery stay
in `npx @microfeed/cli manage auth` so a signed-out owner cannot weaken account security from
the dashboard.
