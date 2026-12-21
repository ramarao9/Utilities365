# Utilities365

Choose the delivery flavor that fits your organization:

- **Electron desktop:** the full application, including optional application-only authentication. Install a packaged build from [Releases](https://github.com/ramarao9/Utilities365/releases).
- **Standalone browser app:** no Electron shell. Runs as a web application and signs in using delegated Entra user authentication.
- **Dynamics model-driven web resource:** hosted by a Dataverse environment and uses the signed-in model-driven app user.

The browser flavors do not use application-only authentication or accept client secrets. See [Browser delivery](#browser-delivery) for setup, deployment and current verification limits.

Refer to the [Wiki](https://github.com/ramarao9/Utilities365/wiki) for documentation on the individual components.

A tool that hopefully eases up some of repetitive tasks involved with querying data and metadata. Although it's a work in progress it was built to speed up the common tasks I experienced as a developer.

The idea is to keep adding useful utilities that solve common problems that we encounter with Dynamics 365. So if you have any suggestions feel free to post an issue. While this tool acts as a basic utility it could also be used as a starter template to help you build your own application.

The development container includes Claude Code. Rebuild the container after opening the project, then run `claude` in the terminal and follow the sign-in prompts. You may need to sign in again after future rebuilds.

Version 2 is a full rewrite on [Electron](https://electronjs.org/) 45, [React](https://react.dev/) 19, [React Router](https://reactrouter.com/) 8, [Tailwind CSS](https://tailwindcss.com/) 4 and [dynamics-web-api](https://github.com/AleksandrRogov/DynamicsWebApi) 2. The desktop app uses [MSAL Node](https://github.com/AzureAD/microsoft-authentication-library-for-js) in the Electron main process; the standalone web app uses MSAL Browser separately.

# Using the Tool

Install Utilities365 from the [Releases](https://github.com/ramarao9/Utilities365/releases) page and launch it. The first time, you'll see the new connection screen.

### Register a desktop app in Entra ID (one time)

For Electron desktop, Utilities365 signs in with **your own** Entra ID app registration.

**To sign in as a user (recommended)**

1. In the Entra admin center go to **App registrations → New registration**.
2. Under **Redirect URI** pick **Public client/native (mobile & desktop)** and enter `http://localhost`.
3. Under **API permissions** add **Dynamics CRM → user_impersonation** (delegated) and grant consent if your tenant requires it.

**To connect as an application (server-to-server)**

1. Create an app registration, then under **Certificates & secrets** create a client secret.
2. In the Power Platform admin center add an **Application user** for the app to your environment and give it a security role.

### Connection screen

| Field                        | Description                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Name**                     | A display name for the connection.                                                                                                         |
| **Org URL**                  | Your environment URL, e.g. `https://contoso.crm.dynamics.com`.                                                                             |
| **Authentication**           | _Sign in as a user_, which opens your default browser and supports MFA, passkeys and Conditional Access, or _Application (client secret)_. |
| **Application (client) ID**  | The app registration's client ID.                                                                                                          |
| **Tenant**                   | Optional. Discovered automatically from the org when left empty.                                                                           |
| **Client secret**            | Application connections only.                                                                                                              |
| **Remember this connection** | Saves the connection on this device, along with an encrypted sign-in cache and, for applications, the encrypted client secret.             |

On the desktop saved-connections screen, search by connection name, environment URL or username. The standalone browser and model-driven web-resource flavors do not have a saved-connections list.

### Security

- Desktop sign-in runs in the Electron **main process**, using the system browser with PKCE. The renderer never sees refresh tokens or client secrets, only short-lived access tokens.
- Saved client secrets and the token cache are encrypted with your OS keychain: DPAPI on Windows, Keychain on macOS, libsecret on Linux. If secure storage isn't available, nothing sensitive is written to disk.
- The UI runs sandboxed with context isolation and a strict Content Security Policy. It can only reach Dataverse hosts, and it can only open https links to Dataverse, Microsoft and GitHub.
- Application-only authentication is available **only in the Electron desktop app**. Never put a client secret in a browser build, `.env` file shipped to users, or web-resource configuration.

### Browser delivery

The browser package is separate from the desktop install. It has its own `web/package.json` and lockfile, and does not install Electron or MSAL Node. From the repository root, install its dependencies with:

```bash
git clone https://github.com/ramarao9/Utilities365.git
cd Utilities365
npm ci --prefix web
```

Use a repository branch or release that includes the `web/` package.

#### Standalone browser app

The standalone app starts with a delegated sign-in form:

![Standalone browser sign-in form with empty environment URL, application ID, and tenant ID fields](resources/browser-sign-in.png)

Run the app locally with:

```bash
npm run dev --prefix web
```

Create a production build and run its browser-bundle checks with:

```bash
npm run build:standalone --prefix web
```

The output is `web/dist/standalone`. Host that directory on an HTTPS origin you control. The app itself uses no Node server at runtime; Node and npm are needed only to install dependencies and build. The development server binds to localhost.

Register a **single-page application (SPA)** in Microsoft Entra ID. Add the exact deployed `redirect.html` URL as an SPA redirect URI, grant the Dataverse **user_impersonation** delegated permission, and obtain any required tenant consent. At sign-in, users enter the Dataverse environment URL, application (client) ID, and tenant ID. Authentication uses MSAL Browser's public-client flow with PKCE and an interactive sign-in; there is no client-secret field, confidential-client flow, application user or app-only access. Users need their own Dataverse access and permissions. If policy requires application-only access, use the desktop app instead.

Tokens are managed in the user's browser session, not encrypted with an operating-system keychain. Use a trusted HTTPS origin and configure restrictive HTTP response headers. The included standalone build adds a Content Security Policy meta element, but `frame-ancestors` must be enforced as an HTTP response header; use `frame-ancestors 'none'` for the main app and allow only the same origin for `redirect.html` if silent authentication requires it. Permit only the Entra and Dataverse endpoints needed by your environment. The build rejects application modules that contain confidential-client or client-secret handling and checks for Electron and Node-only MSAL. Microsoft's MSAL Browser distribution includes generic shared internal client-secret serialization code; this app does not configure or use that capability. Do not remove the targeted checks.

#### Dynamics model-driven web resource

Build the resource package with:

```bash
npm run build:resource --prefix web
```

This produces a single, self-contained file: `web/dist/webresource/utilities365.html`. All JavaScript and CSS are inlined, so it is the only file you upload. The CI pipeline also publishes it as the `web-resource` build artifact, so you can download it from a pipeline run instead of building it yourself.

To install it, open a solution with your publisher prefix and create a web resource of type **Webpage (HTML)**, for example `new_utilities365.html`, then upload the file. To update an existing install, open that web resource, upload the new file over it and publish. The file works under any web resource name, including folder-style names such as `new_/utilities365/index.html`, because it finds `ClientGlobalContext.js.aspx` from its own URL. Open the web resource from the model-driven app (for example, in a site map or on a form).

The multi-file build that the single file is made from is in `web/dist/resource` (an `index.html` and an `assets/` folder); you don't need it unless you prefer to upload the HTML and assets separately.

This flavor does not sign in separately or ask for an application ID. It uses `ClientGlobalContext.js.aspx` to identify the host environment and user, and sends Web API calls to that same environment using the model-driven app's signed-in context. It rejects a non-Dataverse host and a resource hosted on a different origin. Access is limited to the host user's Dataverse security roles; it does not provide app-only permissions or work as an independent web app. Microsoft documents that `parent.Xrm` is not available in every HTML web-resource location, so this implementation uses the web-resource global context and same-origin Web API instead of relying on `parent.Xrm`.

The resource build does not use a custom CSP or broaden Dynamics origins. Follow the environment's own policies. Validate all required operations and permissions in the target model-driven app before rollout; the development checks used a simulated same-origin host, not a live Dataverse environment. Mobile/offline behavior and organization-specific CSP compatibility have not been verified.

#### Browser verification status

The browser package provides `npm test --prefix web`, `npm run typecheck --prefix web`, and `npm run build --prefix web` to test, typecheck, build both flavors and run bundle security checks. The standalone app was smoke-tested locally and the web-resource entry was exercised with a simulated host. Neither has been validated against a live Entra tenant or Dataverse environment. A clean browser-package install was also checked to ensure it has no Electron or `@azure/msal-node` dependency.

### Upgrading from v1

On first launch v2 imports your saved v1 connections, moves any client secret into encrypted storage, and deletes v1's plaintext `cache.json`. You'll be asked to sign in once more. Connections that used the built-in Microsoft sample app aren't imported: register your own app as described above.

After successful login you would see the home page as below

![](https://ramarao.blob.core.windows.net/utilities365/HomePage.jpg)

### Switching Between Orgs

You can easily switch between orgs by clicking **Sign out** in the top bar and connecting to another saved connection.

![](https://ramarao.blob.core.windows.net/utilities365/SignOut.jpg)

### CLI

There are times as a developer when you need to perform certain tasks in the web client but often times you have to perform multiple clicks or navigate certain steps to reach the desired destination or perform some operations.

Some of these operations could include testing, grabbing the metadata or quickly validating the data changes. Having the ability to perform all these tasks from a single location could significantly improve productivity. While there are tools like Postman which could help these tasks it requires setup and configuration and the ability to build the request object.

![](https://ramarao.blob.core.windows.net/utilities365/SampleQuery.jpg)

For a complete list of commands refer to the Wiki.

The CLI displays at most 100 array entries per response, including nested JSON; the same limit applies to output variables. A truncation notice appears when additional entries were omitted. Table output shows the number displayed, not a complete result count.

### Query Studio

The **Query Studio** tool (FetchXML) is available in all three flavors. Pick a **Table** (a searchable list of every table in the environment) and optionally one of its system or personal **Views** to start from, or paste your own query. Picking a new table starts a fresh query for it, and asks for confirmation first if the current FetchXML has been edited; a **Modified** badge shows when the query has changed since a view was loaded (the saved view itself is never changed). **Names** switches column and table headings between friendly and logical names.

The **FetchXML** tab holds the editable query. Beside it, **Query structure** shows the query as a tree: select an element to edit or remove it, and it stays in sync with the XML. In the **Query builder**, **Apply to** chooses the base table or a linked table, and the **Columns**, **Filters** and **Related tables** tabs use Dataverse metadata to add to the XML; the builder does not visually round-trip every FetchXML feature. Editing the XML to a different base table reloads metadata and resets builder selections without changing the XML. Permissions to read metadata and queried data are required.

![Query Studio with the Active Accounts view loaded: the FetchXML editor, the query structure tree and the query builder's Columns tab](resources/fetch-tool.png)

Run a preview to see a page of results on the **Results** tab, as a table or JSON, or explicitly count or export all matching rows. Columns from related tables are labelled with their alias, and the footer shows the number of rows on the page and how many are selected. On wide screens each panel scrolls on its own, so the page itself does not move as the query grows.

![Query Studio results for the Active Accounts view joined to each account's primary contact, with two rows selected and the Related tables tab open](resources/query-studio-results.png)

The toolbar formats XML before preview, count and export; **Format** also works independently. Formatting preserves attributes and text values, and supports declarations, comments and namespaces. It rejects document types, CDATA and `xml:space` rather than changing whitespace-sensitive content. The query structure and builder appear beside the editor on wide screens and below it on narrow screens.

Preview-table checkboxes select the current page only. The **activate** (check) and **deactivate** (slash) buttons above the table show how many records are selected; both require confirmation and operate on unique base-record IDs, even when joins repeat rows. Include the unaliased primary ID in the base projection. Actions are disabled if IDs, metadata or a safely identifiable active/inactive state and default status are unavailable; child, activity, intersect and enforced-transition tables are not supported. State labels must unambiguously identify active and inactive; customized or non-English-only labels may not be recognized. The operation reports individual outcomes and stops between records on cancellation. A network error can leave the outcome of an individual request uncertain; refresh the preview before retrying.

The CLI also prompts for pasted XML. Submit the multiline prompt with Ctrl+Enter (Cmd+Enter on macOS):

```text
execute fetchxml
execute fetchxml --output json
execute fetchxml --count
execute fetchxml --export json
execute fetchxml --export csv
```

Preview shows only the returned page; it is not a full count. Full count and export page through results independently of the 100-entry CLI display limit. The count counts result rows, including duplicates produced by joins, and honors `top`. Count projects the base table's primary ID only. Progress and cancellation are available for full operations; an error or cancellation never downloads a partial export. Live data changes during paging can affect counts and exports.

For safe paging and primary-ID projection, full operations reject distinct or aggregate/grouped queries, alias-based ordering, existing paging attributes and unsupported link types. Linked entities must have unique aliases and use `inner` or `outer` joins; move link-entity orders to the base entity using `entityname`. Stable primary-ID ordering is appended to non-`top` queries. `top` is not combined with paging and must be at most 5,000; if the host cannot return the complete `top` result in one request, the operation fails rather than reporting a partial result. When a paging cookie is unavailable, Dataverse simple paging cannot retrieve beyond 50,000 rows; the tool reports an error at the boundary when completeness cannot be established. Refine the query or use a supported cookie-based query.

Exports are created locally as JSON or UTF-8 CSV and can require substantial browser memory for large result sets. CSV quotes fields and prefixes spreadsheet-formula-like values with an apostrophe to reduce formula injection. Downloads require browser or host permission; model-driven app policies may prevent them. No live Dataverse environment was available to verify paging, permissions or web-resource downloads; validate these in your own environment before relying on full exports or counts.

### Local AI (desktop only)

Query Studio can **Generate** FetchXML from a plain-English request and **Explain** the current query, using a model that runs on your own computer, such as [Foundry Local](https://learn.microsoft.com/azure/foundry-local/what-is-foundry-local). Nothing is sent to a cloud service and there is no per-use cost. Any server with an OpenAI-compatible API on this computer also works, including Ollama and LM Studio.

1. Install Foundry Local: `winget install Microsoft.FoundryLocal` (Windows) or `brew install microsoft/foundrylocal/foundrylocal` (macOS).
2. Download and start a model: `foundry run phi-4-mini`. Versions before 0.14 use `foundry model run phi-4-mini`.
3. In Utilities365 open **Settings** (gear icon) → **Local AI**, click **Detect Foundry Local**, pick the model, tick **Use Local AI in Query Studio** and **Save**.

Foundry Local picks a new port each time its server starts. Utilities365 finds it again automatically and updates Settings. To keep one port instead, run `foundry config set port 5273`. Models that aren't loaded yet are loaded on first use; the first request after loading can take a while on a CPU, and the request timeout is under **Advanced**.

Generate always builds a query for the table selected in **Table**. The model returns a small JSON description of the query, never raw XML. Utilities365 checks every column, operator and value against Dataverse metadata, turns choice labels such as "Accounting" into their values, and asks the model once to fix any problems. Anything it still can't use is left out and listed, and the result is shown for review. It replaces your query only when you click **Apply to query**, and it never runs the query itself. Small models (3–4B parameters) handle simple filters and sorting well but can miss parts of longer requests. Use a larger model when your hardware allows, and always check the result.

Privacy and security:

- Only endpoints on this computer are accepted (`localhost`, `127.0.0.0/8`, `[::1]`). Requests are made by the main process, and redirects are refused.
- The model receives table and column names and labels, choice labels, your request and, for Explain, the query text. Record data is never sent.
- An optional API key, which Foundry Local and Ollama don't need, is encrypted with the OS keychain and never reaches the UI.

# Development

Requirements: Node.js 22.22.2 or later for the browser package; use a current supported Node.js 22 release for all development.

```bash
npm ci
npm run dev          # start the app with hot reload
npm run typecheck    # TypeScript (main + renderer)
npm run lint         # ESLint
npm test             # Vitest
npm run build        # compile the Electron app
npm run pack         # build an unpacked desktop app
npm run dist         # package desktop installers into release/<version>
npm run dist:win     # Windows NSIS installer
npm run dist:mac     # macOS DMG
npm run dist:linux   # Linux AppImage
```

`npm run dev`, `npm run build` and `npm run dist` operate on the Electron desktop app. The separate browser commands above install/build the package under `web/`; they do not launch Electron.

Project layout:

```
src/main/       Electron main process: windows, security, IPC, Entra ID (MSAL), encrypted storage
src/preload/    The narrow, typed bridge exposed to the UI as window.u365
src/shared/     IPC contract shared by all processes
src/renderer/   React UI: routes/, components/, store/ (Zustand), lib/dataverse.ts
src/renderer/domain/   CLI parsing, IntelliSense and Dataverse metadata services
```

Feedback and contributions welcome!
