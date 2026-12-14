[English home](../README.en.md) · [繁體中文](studio.md)

# Companion Studio

Open the Windows app, select AHC or Hermes, then choose **創作室** (Studio). Check the target at the top right. You can switch targets without losing your draft. The offline demo and your own connections have separate appearance settings.

![Side-by-side reference and animated preview with the eight pose editor](media/studio.png)

## Try a complete animation without an API key

1. In **角色庫** (Library), choose **載入此服務的八格示範** to load the eight example poses for the selected service. Save any draft you want to keep first.
2. In **動作** (Motion), pick a pose and adjust its face crop. Choose **工作** (Working) or **完成** (Done) and click **重播** (Replay).
3. Click **儲存並套用** (Save and apply). The desktop character and panel portrait update together. Use **復原上次套用** in Library to undo.

## Build your character

**Identity.** Enter a name or select up to five Markdown, plain text or JSON files under 256 KiB each. IDENTITY.md, SOUL.md and AGENTS.md are common starting points. Use explicit labels such as `Name: Rowan`, `Alias: Ro` and `Appearance: grey eyes, short auburn hair`. JSON fields may be at the top level, in `identity` or `profile`, or within the `agents` array. Click each value you want to use. Free-form prose may require manual entry. Instructions in files are never executed. Start with a name badge using **用名字製作圖示** if you have no pictures yet.

**Canonical art.** Add one to four PNG or JPEG files using **加入參考圖**. Limits are 16 MiB, 20 megapixels and 8192 pixels on either side per file. The first image is the main reference. Choose **裁切** (Crop) for a multi-view sheet. Assign the remaining images to face, profile, clothing or detail. Record distinctive features separately from style and outfit. After changing the primary reference, press **以主圖建立立繪** to use it as the idle pose. A single frame displays static art with changing task status. Generating a full body from a headshot requires inventing details outside the reference.

**Motion.** Upload full poses one at a time with **替換所選格** or choose **匯入圖集** to import a transparent sheet with four equal columns and two equal rows. Keep hair and feet in frame. The expandable section in Motion provides a prompt for external tools.

| Column 1 | Column 2 | Column 3 | Column 4 |
| --- | --- | --- | --- |
| Idle | Blink | Raise hand | Wave |
| Write | Move pen | Speak | Open mouth |

The app estimates framing and foot placement from visible pixels. For flat backgrounds, enable **去除相近的邊緣底色** before sheet import, or click **重新對齊** (Realign) after changing the background tolerance, horizontal offset or foot height. This removes connected pixels close to the corner colors. Use transparent PNGs for complex backgrounds. Adjust face position and crop size separately. Missing poses fall back to idle. Read-aloud cycles mouth shapes. Reduced motion holds a still frame.

## Optional AI illustration

- Use your own [OpenAI image editing endpoint](https://developers.openai.com/api/reference/resources/images/methods/edit/) or a compatible service. **本機範例** fills in a loopback address for a server you supply. Remote endpoints require HTTPS. Agent tokens are never used for image generation.
- Under **AI 製作**, specify the full endpoint ending in `/images/edits`, a supported model, key if required and visual style. Click **用參考圖生成 1 張定稿** to request one draft. Check the reference images, destination, text and request count before confirming. Check provider rates first. Each pose is a separate request and may incur charges. Keep private information out of visual descriptions.
- Use **原圖對照** to compare the face, clothing and proportions. You can also use your own idle pose. Approve the idle image, then choose **生成缺少的畫格** to fill up to seven empty slots. Only the approved idle pose is sent as the reference for this step. Select a non-idle pose in Motion and use **重做所選格** to redo it. Replacing the idle image leaves existing poses intact.
- **停止生成** stops waiting locally and cancels subsequent requests. Already submitted work may be billable. Check the provider before retrying. Received poses stay in the current draft, and the app never automatically resubmits uncertain requests. Save before closing Studio, locking Windows or suspending. Closing the window discards unsaved drafts and the temporary key.
- The service must accept multipart POST with `image` or multiple `image[]` inputs, `model`, `prompt`, `size=1024x1536`, `background=transparent`, `output_format=png` and `n=1`, returning `data[0].b64_json`. Responses are limited to 20 MiB and 180 seconds per request. Visual quality and likeness depend on the selected provider. Review every frame.

## Save and share

Saving creates a new version. Electron safeStorage encrypts the local library under `%APPDATA%\Agent Desktop Companion\companions`. The app restores the appearance for the current connection on startup. Reapply a saved character to a different connection from Library. Changing an appearance leaves agent instructions, permissions, receipts and conversation routing intact.

**匯出** (Export) creates an **unencrypted** `.companion` JSON file up to 16 MiB. It contains the `companion/1` format identifier, display name and eight frame slots. Each populated slot contains a normalized 512 × 896 PNG data URL, square face crop and SHA-256 of the data URL. The idle slot is required. The player supplies timing. Checksums detect corruption but do not authenticate authorship. Import validates and opens a draft. Apply it when ready.

Share only artwork you may distribute. The name and visible images identify the character, including any reference used as a pose. Source documents, unused references, local notes, keys and chat history are excluded. Keep backups outside your checkout.
