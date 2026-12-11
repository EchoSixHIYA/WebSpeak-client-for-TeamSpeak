# TeamSpeak zh-CN 频道提示音

这三个文件取自项目所有者提供的 `Chinese Soundpack (zh-CN).ts3_soundpack`
（`package.ini` 中 `Author = Licardo`），对应管理控制台「提示音」页的三个槽位。
管理员上传自定义音频后，访客会优先播放上传文件；未上传或解码失败时回退到这里的默认语音。

| 文件 | 原始文件 | 语音内容 | 触发 |
| --- | --- | --- | --- |
| `channel-enter.wav` | `neutral_switched_tocurrentchannel.wav` | 用户加入您的频道。 | 连接服务器进入当前频道，或从其他频道切换进来 |
| `channel-exit.wav` | `neutral_switched_awayfromcurrentchannel.wav` | 用户离开您的频道。 | 从当前频道切换到其他频道 |
| `channel-disconnect.wav` | `neutral_connection_disconnected_currentchannel.wav` | 用户已从您的频道中断开连接。 | 从当前频道直接断开服务器 |

对外分发前请确认声音素材的授权；代码中的兜底提示音不依赖这些文件。
