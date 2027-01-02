# Join your first voice channel

If you have a WebSpeak invitation, open it in your browser. Have a nickname and a microphone ready. If you are setting up the site for others, follow the [hosting guide](/en/guide/getting-started).

## 1. Choose the right address {#address}

| What you have | What to do |
| --- | --- |
| An invitation starting with `https://` | Open the full URL in your browser, including its invitation parameters. |
| A WebSpeak site URL | Open the home page. If it asks only for a nickname and channel, the host has selected the server. |
| A TeamSpeak address such as `voice.example.com:12345` | Open a trusted WebSpeak site that allows custom servers. Enter the address and voice port there. |

Leave the port blank to use the domain’s SRV record. Typing `9987` skips discovery. The `3040` in a WebSpeak URL normally belongs to the web gateway, not the voice server.

## 2. Enter the channel {#join}

![Home with a fixed server](/screenshots/webspeak-en-home.png)

1. Pick a recognizable nickname. Enter the server password if required. A protected channel asks for its own password separately.
2. Leave the channel blank to start in the default channel. Select **Enter voice space** and allow microphone access when prompted.
3. Find yourself in the member list. Select another channel by name to move there. On a phone, open the channel list first and tap the destination.

![Voice room with channels, members and audio controls](/screenshots/webspeak-en.png)

## 3. Check both directions {#test}

Use headphones. In **Audio configuration**, run **Microphone test** and listen to the recording. This checks local capture and playback. Next, take turns speaking with someone in the same channel and compare the send and receive counters in **Voice status**.

- **No local playback.** Check microphone permissions in your browser and OS. Select the correct input and watch its level while speaking.
- **Local playback works but others cannot hear you.** Check mute, confirm the channel and see whether the send counter rises as you talk.
- **You cannot hear others.** Have someone speak for several seconds. If the receive counter rises, check the output device, speaker mute and that member’s volume. Otherwise check the [voice transport](/en/config/audio-and-calls).

Before refreshing or leaving, select **Export audio and background call diagnostics** in **Voice status**. Note the device, browser and time of the problem. See [troubleshooting](/en/faq/) for next steps.

## 4. Keep your identity {#identity}

To keep existing server permissions, expand the identity options before joining and select **Import identity**. Drop a TeamSpeak `.ini` file or paste its `identity=...` entry. A matching nickname alone does not restore permissions. Export your identity before changing devices or clearing browsing data.

::: warning The identity file contains a private key
The selected identity is sent to this WebSpeak gateway at login. Only import it on a site you trust. Keep identities, invitation links and passwords out of public issues.
:::

Next, learn how to [share a screen with sound](/en/config/screen-sharing).

## Lite mode on desktop {#lite}

Open **Skins → Lite mode** on a computer. Switching during a call asks you to leave the room first. Reconnect on the Lite page. To use skins, plugins or the full audio controls, select **Return to normal mode** at the top.

Lite supports calls, channel switching, text chat and [screen sharing](/en/config/screen-sharing#quality). You can also switch servers if the site allows it. A hidden tab pauses list rendering and refreshes it when you return. Chat retains only recent messages.

The default entry at `/lite/plain/` requires WebRTC for voice. If the connection fails, try **Compatibility mode** at `/lite/`.
