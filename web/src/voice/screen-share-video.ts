/** Detach only the player. The engine owns the tracks, which may also be
 * feeding a second viewer or a replacement player after a layout change. */
export function releaseShareVideo(video: HTMLVideoElement | null | undefined): void {
  if (!video?.srcObject) return;
  if (document.pictureInPictureElement === video) {
    void document.exitPictureInPicture().catch(() => undefined);
  }
  video.pause();
  video.srcObject = null;
  video.load();
}
