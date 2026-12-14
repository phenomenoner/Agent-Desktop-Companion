[Back to the English guide](../README.en.md) · [繁體中文](connections.md)

# Connect your agents

Companion is a Windows client. Bring a compatible service you’re authorized to use, its task or session identifiers, and your own credentials. The repository includes the connectors and an offline demo. You supply the servers, models, certificates and any private networking.

## First connection

1. Select **AHC** or **Hermes**, open **設定** (Settings) and choose **已授權的服務** (Authorized service). Each companion has separate settings. You can leave one in demo mode.
2. Enter an HTTPS origin under **服務來源**, for example `https://agent.example.org`, without a path or trailing slash. HTTP is limited to loopback addresses such as `http://127.0.0.1:8080`. Redirects are rejected. Profile names accept letters, digits, underscores and hyphens.
3. Enter the fields below and the service token (**服務權杖**). Leave the write checkbox **unchecked**. Select **儲存並連線** (Save and connect). Verify the task and sync status in the panel.
4. To allow changes, reopen settings, re-enter the tokens and check **允許手動送出工作與控制請求**. Each remote action requires confirmation and may create records or incur charges. Available actions depend on permissions and current task state.

| | Lyria · AHC | Lady H · Hermes |
| --- | --- | --- |
| Protocol | MCP with AHC task tools, default path `/mcp` | Hermes Runs API with `/v1/capabilities` |
| Identity | Task ID, positive generation number (世代) and goal digest (目標摘要雜湊). The digest distinguishes local records | Session ID. Supply the matching Run ID to inspect an existing run |
| Options | To pin a conversation, enter its server-issued 64-character lowercase hex route digest. This limits actions to continuing that conversation. The task timeline stays shared | Profile `default` uses `/v1`. Named profiles use `/p/<profile>/v1` |
| Access | Reading requires `get_task`, `get_session_events` and `get_turn`. Operator controls require a separate, distinct operator token | The service advertises available actions. An existing run must belong to the configured session |

## Privacy and recovery

- Electron `safeStorage` encrypts connection settings and necessary work identifiers in `%APPDATA%\Agent Desktop Companion\connections.dat`. The app reconnects on subsequent launches. Saved tokens are never filled back into the form. Finish active work before switching back to **離線示範** (Offline demo).
- Remote messages stay out of desktop bubbles. Hide the panel and stop read-aloud before screen sharing. Locking Windows hides the panel.
- If a companion goes offline, check the service, certificate, identifiers and token, then press **同步** (Sync). If submission status is uncertain, verify the original request on the service before taking action. Keep the local record and avoid duplicate submissions.
- When reporting issues, include redacted errors, versions and reproduction steps. Keep tokens, connection files, private conversations and receipts out of public reports.

See the [AHC adapter](../host/ahc.cjs), [Hermes adapter](../host/hermes.cjs) and [transport restrictions](../host/transport.cjs) for exact protocol details.
