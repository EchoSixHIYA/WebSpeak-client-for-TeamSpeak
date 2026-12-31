# Choose and manage skins

Skins change the home page, the voice room and the demo. You can choose a different skin from other people in the same room. The admin console keeps its own appearance.

## Switch skins {#choose}

1. Open the skin menu in the header on the home page or in a room. On a phone, open **More** in the room first.
2. Choose **Day mode Pro** or **Night mode Pro**. To use the original layout, select Day mode or Night mode without Pro.
3. Reload the page. Your choice persists as long as the browser can save site data and the skin remains available.

![Skin menu with the two Pro skins first and both original modes below](/screenshots/webspeak-en-menu.png)

_The screenshot shows the menu on the main branch. The order in release 0.3.9 can differ._ [Changes on the main branch](/en/guide/changelog#unreleased)

## Which skin opens by default? {#default}

An available skin you chose in this browser for this site takes priority. Otherwise WebSpeak uses the instance default set by the administrator. If none is set, it uses **Day mode Pro**.

For example, if an administrator sets Night mode Pro as the default, new visitors see Night mode Pro. A visitor who already chose Classic still sees Classic.

## Use apps in the Pro workspace {#apps}

With the right pane open on desktop, choose **Manage pinned apps**, then **Open app library**. Collapse the pane to move the library button to the top toolbar.

After opening an enabled app, you can switch back to chat. Expanding or collapsing the side pane keeps the docked app running.

[Missing the library or skin menu?](/en/faq/#skins)

## Install a skin for an instance {#manage}

1. In `/admin/skins`, open the skin store and choose a skin from the [community catalog](https://github.com/Huddle-Up-Forge/webspeak-skins). You can also upload a `.wskin` file on the instance skins tab.
2. Enable the installed skin. To use it for new visitors, set it as the default. Check the home page in a fresh browser profile.

**Protected skins** include both Pro modes, the original day and night modes, ILLUSIA, Classic and KAAK. Administrators cannot disable, replace or remove them. KAAK ships with WebSpeak but requires consent to third-party content. Visitors can change consent in the skin menu.

## Create a skin {#author}

Start with the [split workspace example](/en/reference/skin-development#workspace) and choose a manifest version. Give your package its own ID. See the [developer guide](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) and [skin development Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) before publishing.
