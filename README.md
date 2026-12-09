# Utilities365

Refer to the [Releases](https://github.com/ramarao9/Utilities365/releases) section for the compiled zip file.

Refer to the [Wiki](https://github.com/ramarao9/Utilities365/wiki) for documentation on the individual components. 

A tool that hopefully eases up some of repetitive tasks involved with querying data and metadata. Although it's a work in progress it was built to speed up the common tasks I experienced as a developer. 

The idea is to keep adding useful utilities that solve common problems that we encounter with Dynamics 365. So if you have any suggestions feel free to post an issue. While this tool acts as a basic utility it could also be used as a starter template to help you build your own application.

The development container includes Claude Code. Rebuild the container after opening the project, then run `claude` in the terminal and follow the sign-in prompts. You may need to sign in again after future rebuilds.

Version 2 is a full rewrite on a current, secure stack: [Electron](https://electronjs.org/) 45, [React](https://react.dev/) 19, [React Router](https://reactrouter.com/) 8, [Tailwind CSS](https://tailwindcss.com/) 4, [MSAL Node](https://github.com/AzureAD/microsoft-authentication-library-for-js) 7 and [dynamics-web-api](https://github.com/AleksandrRogov/DynamicsWebApi) 2, built with [electron-vite](https://electron-vite.org/).

# Using the Tool

Install Utilities365 from the [Releases](https://github.com/ramarao9/Utilities365/releases) page and launch it. The first time, you'll see the new connection screen.

### Register an app in Entra ID (one time)

Utilities365 signs in with **your own** Entra ID app registration.

**To sign in as a user (recommended)**

1. In the Entra admin center go to **App registrations → New registration**.
2. Under **Redirect URI** pick **Public client/native (mobile & desktop)** and enter `http://localhost`.
3. Under **API permissions** add **Dynamics CRM → user_impersonation** (delegated) and grant consent if your tenant requires it.

**To connect as an application (server-to-server)**

1. Create an app registration, then under **Certificates & secrets** create a client secret.
2. In the Power Platform admin center add an **Application user** for the app to your environment and give it a security role.

### Connection screen

| Field | Description |
| --- | --- |
| **Name** | A display name for the connection. |
| **Org URL** | Your environment URL, e.g. `https://contoso.crm.dynamics.com`. |
| **Authentication** | *Sign in as a user*, which opens your default browser and supports MFA, passkeys and Conditional Access, or *Application (client secret)*. |
| **Application (client) ID** | The app registration's client ID. |
| **Tenant** | Optional. Discovered automatically from the org when left empty. |
| **Client secret** | Application connections only. |
| **Remember this connection** | Saves the connection on this device, along with an encrypted sign-in cache and, for applications, the encrypted client secret. |

### Security

- Sign-in runs in the Electron **main process**, using the system browser with PKCE. The UI never sees refresh tokens or client secrets, only short-lived access tokens.
- Saved client secrets and the token cache are encrypted with your OS keychain: DPAPI on Windows, Keychain on macOS, libsecret on Linux. If secure storage isn't available, nothing sensitive is written to disk.
- The UI runs sandboxed with context isolation and a strict Content Security Policy. It can only reach Dataverse hosts, and it can only open https links to Dataverse, Microsoft and GitHub.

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

# Development

Requirements: Node.js 22.12 or later.

```bash
npm install
npm run dev          # start the app with hot reload
npm run typecheck    # TypeScript (main + renderer)
npm run lint         # ESLint
npm test             # Vitest
npm run dist         # build installers into release/<version>
```

Project layout:

```
src/main/       Electron main process: windows, security, IPC, Entra ID (MSAL), encrypted storage
src/preload/    The narrow, typed bridge exposed to the UI as window.u365
src/shared/     IPC contract shared by all processes
src/renderer/   React UI: routes/, components/, store/ (Zustand), lib/dataverse.ts
src/renderer/domain/   CLI parsing, IntelliSense and Dataverse metadata services
```

Feedback and contributions welcome!
