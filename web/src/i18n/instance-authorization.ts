import type { SiteLanguage } from '../../../src/site-copy.js';
const en = {
  controls: 'Apps will ask separately before they can control your microphone or sound, or send messages on your behalf.',
  controlPrompt: 'Allow this app to perform the following actions until you close it?',
  audio: 'Mute or unmute your microphone and sound, and open audio settings',
  chat: 'Send messages to the current channel in your name',
  menu: 'Authorization', title: 'Skins & plugins',
  description: 'To provide customization and plugin features, third-party skins and plugins supplied by this WebSpeak instance may access information displayed in your channels, such as member names, channel details and chat messages. Connection credentials are excluded. Each WebSpeak instance is maintained by its own service provider.',
  choice: 'I allow this instance’s third-party skins and plugins to use this information.',
  alternative: 'If you decline, you can still use the four official skins: Day, Night, ILLUSIA and Classic. Other skins (including KAAK) and plugins will be hidden. You can change this choice in the skin menu at any time.',
  accept: 'Agree and continue', decline: 'Use official skins only', save: 'Save', enabled: 'On', disabled: 'Off',
};
export const instanceAuthorizationCopy: Record<SiteLanguage, typeof en> = {
  en,
  zh: {
    controls: '插件如需控制麦克风、声音或以你的身份发消息，打开时会单独请求授权。',
    controlPrompt: '允许此应用在本次打开期间执行以下操作吗？',
    audio: '开启或关闭你的麦克风和声音，打开音频设置',
    chat: '以你的身份向当前频道发送消息',
    menu: '授权', title: '皮肤与插件授权', description: '为了正常提供美化与插件功能，当前 WebSpeak 实例提供的第三方皮肤及插件可能需要读取频道中显示的信息，例如成员昵称、频道信息和聊天内容，不包括连接凭据。每个 WebSpeak 实例由各自的服务提供者维护。', choice: '我同意当前实例提供的第三方皮肤与插件使用上述信息。', alternative: '若不同意，仍可使用日间、夜间、ILLUSIA 和 Classic 四款官方皮肤；其他皮肤（包括 KAAK）及插件将被隐藏。你可以随时在皮肤菜单的“授权”中更改选择。', accept: '同意并继续', decline: '仅使用官方皮肤', save: '保存', enabled: '已开启', disabled: '已关闭' },
  de: {
    controls: 'Für die Steuerung von Mikrofon und Ton oder das Senden von Nachrichten in deinem Namen fragen Apps beim Öffnen gesondert nach.',
    controlPrompt: 'Darf diese App bis zum Schließen folgende Aktionen ausführen?',
    audio: 'Mikrofon und Ton ein- oder ausschalten und Audioeinstellungen öffnen',
    chat: 'Nachrichten in deinem Namen an den aktuellen Kanal senden',
    menu: 'Berechtigung', title: 'Designs & Plugins', description: 'Designs und Plugins von Drittanbietern dieser WebSpeak-Instanz können für ihre Funktionen auf angezeigte Kanalinformationen zugreifen, etwa Mitgliedsnamen, Kanaldetails und Chatnachrichten. Verbindungszugangsdaten sind ausgeschlossen. Jede Instanz wird von ihrem eigenen Dienstanbieter betrieben.', choice: 'Ich erlaube den Designs und Plugins dieser Instanz die Nutzung dieser Informationen.', alternative: 'Ohne Zustimmung bleiben die vier offiziellen Designs Tag, Nacht, ILLUSIA und Classic verfügbar. Andere Designs (einschließlich KAAK) und Plugins werden ausgeblendet. Die Auswahl lässt sich jederzeit im Designmenü ändern.', accept: 'Zustimmen und fortfahren', decline: 'Nur offizielle Designs', save: 'Speichern', enabled: 'An', disabled: 'Aus' },
  ru: {
    controls: 'Приложения отдельно запросят разрешение на управление микрофоном и звуком или отправку сообщений от вашего имени.',
    controlPrompt: 'Разрешить приложению следующие действия до его закрытия?',
    audio: 'Включать и отключать микрофон и звук, открывать настройки аудио',
    chat: 'Отправлять сообщения в текущий канал от вашего имени',
    menu: 'Разрешение', title: 'Темы и плагины', description: 'Сторонние темы и плагины этого экземпляра WebSpeak могут использовать сведения, отображаемые в каналах: имена участников, данные каналов и сообщения чата. Учётные данные подключения исключены. Каждый экземпляр обслуживает собственный поставщик услуг.', choice: 'Я разрешаю сторонним темам и плагинам этого экземпляра использовать эти сведения.', alternative: 'Без согласия доступны четыре официальные темы: дневная, ночная, ILLUSIA и Classic. Другие темы (включая KAAK) и плагины будут скрыты. Выбор можно изменить в меню тем.', accept: 'Разрешить и продолжить', decline: 'Только официальные темы', save: 'Сохранить', enabled: 'Включено', disabled: 'Выключено' },
  ja: {
    controls: 'マイクや音声の操作、あなたの名前でのメッセージ送信には、アプリを開くときに別途許可を求めます。',
    controlPrompt: 'このアプリを閉じるまで、次の操作を許可しますか？',
    audio: 'マイクと音声のオン・オフを切り替え、音声設定を開く',
    chat: 'あなたの名前で現在のチャンネルにメッセージを送信する',
    menu: '許可', title: 'スキンとプラグイン', description: 'この WebSpeak インスタンスが提供するサードパーティ製スキンとプラグインは、機能の提供のためにメンバー名、チャンネル情報、チャットなどの表示情報を利用する場合があります。接続用の認証情報は含まれません。各インスタンスはそれぞれのサービス提供者が管理しています。', choice: 'このインスタンスのスキンとプラグインによる上記情報の利用に同意します。', alternative: '同意しない場合も、公式の昼・夜・ILLUSIA・Classic の4つのスキンを使用できます。その他のスキン（KAAK を含む）とプラグインは非表示になります。スキンメニューからいつでも変更できます。', accept: '同意して続ける', decline: '公式スキンのみ使用', save: '保存', enabled: '有効', disabled: '無効' },
};
