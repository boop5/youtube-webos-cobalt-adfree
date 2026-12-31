const originalStringify = JSON.stringify;

function isPrimitive(value) {
  return Object(value) !== value;
}

function stringify(value, replacer, space) {
  if (!isPrimitive(value)) {
    // Ask TVHTML5 for its native avatar shortcut on watch requests.
    const watch = value?.context?.client?.tvAppInfo?.watchPageInfo;
    if (watch?.enableDirectToChannelPage === false && value.videoId) {
      Reflect.set(watch, 'enableDirectToChannelPage', true);
    }

    const ctx = value?.playbackContext?.contentPlaybackContext;

    if (!isPrimitive(ctx)) {
      ctx.isInlinePlaybackNoAd = true;
      console.info('[ytaf] Set playbackContext.contentPlaybackContext.isInlinePlaybackNoAd');
    }
  }

  return originalStringify(value, replacer, space);
}

JSON.stringify = stringify;
