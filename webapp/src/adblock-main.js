console.info('[ytaf] adblock-main.js LOADING');

import './text-data-guard';
import 'whatwg-fetch';
import './domrect-polyfill';
import './json-stringify-hook';
import './ui.js';

import { handleInitialLaunch, handleRelaunch, waitForChildAdd } from './utils';
import { configRead } from './config.js';
import { userScriptStartUI, showNotification } from './ui.js';
import { userScriptStartSponsoredQrCodeUI } from './sponsored-qr-code-ui.js';
import { userScriptStartAdBlock } from './adblock.js';
import { userScriptStartShortsBlockUI } from './shorts-block.js';
import { userScriptStartSponsorBlock } from './sponsorblock.js';
import { userScriptStartReturnYouTubeDislike } from './returnyoutubedislike.js';
import { installDeArrow } from './dearrow.js';
import { createOembedClient, installOriginalVideoTitles } from './original-titles.mjs';
import { installAiSListTiles } from './aislist-tiles.mjs';
import { isListedHandle } from './aislist-handles.mjs';
import { resetAutoLogin } from './auto-login.js';
import { installQualityPreference } from './quality-preference.mjs';
import { installAutoSubtitles } from './auto-subtitles.mjs';
import { createAutoSubtitleAccess } from './subtitle-shortcut.js';
import { userScriptStartOledBlackTheme } from './oled-black-theme.js';
import { userScriptStartEndscreenCards } from './endscreen-cards.js';
import { userScriptStartOnScreenClock } from './on-screen-clock.js';
import { installQueuePanel } from './queue-panel.mjs';
import './queue-panel.css';
import { installChapterPanel } from './chapter-panel.mjs';
import './chapter-panel.css';
import { createDiscoverSource } from './discover.mjs';
import { createDiscoverPanel } from './discover-panel.mjs';
import { discoverText } from './languages/discover.mjs';
import './discover-panel.css';
import { queueText } from './languages/queue.mjs';
import { userScriptStartVisualizerAutoStart } from './visualizer-auto-start.js';
import { installVoiceImeHint } from './voice-ime-hint.mjs';
import { text as langText } from './languages/index.js';

console.info('[ytaf] adblock-main.js LOADED, all imports successful');

console.info('[ytaf] adblock-main.js LOADED, imports ready');

document.addEventListener(
  'webOSRelaunch',
  (evt) => {
    console.info('RELAUNCH:', evt, window.launchParams);
    resetAutoLogin();
    handleRelaunch(evt.detail);
  },
  true
);

// This IIFE is to keep the video element fill the entire window so that screensaver doesn't kick in.
(async () => {
  /** @type {HTMLVideoElement} */
  const video = await waitForChildAdd(
    document.body,
    (node) => node instanceof HTMLVideoElement
  );

  const playerCtrlObs = new MutationObserver(() => {
    const style = video.style;

    const targetWidth = `${window.innerWidth}px`;
    const targetHeight = `${window.innerHeight}px`;
    const targetLeft = '0px';
    // YT uses a negative top to hide player when not in use. Don't know why but let's not affect it.
    const targetTop =
      style.top === `-${window.innerHeight}px` ? style.top : '0px';

    /**
     * Check to see if identical before assignment as some webOS versions will trigger a mutation
     * mutation event even if the assignment effectively does nothing, leading to an infinite loop.
     */
    style.width !== targetWidth && (style.width = targetWidth);
    style.height !== targetHeight && (style.height = targetHeight);
    style.left !== targetLeft && (style.left = targetLeft);
    style.top !== targetTop && (style.top = targetTop);
  });

  playerCtrlObs.observe(video, {
    attributes: true,
    attributeFilter: ['style']
  });
})();

function startOptionalHook(configKey, startHook) {
  const enabled = configRead(configKey);
  console.info(`[ytaf] hook-check ${configKey} =>`, enabled);

  if (!enabled) {
    console.info(`[ytaf] hook-skip ${configKey}`);
    return;
  }

  try {
    console.info(`[ytaf] hook-start ${configKey}`);
    startHook();
    console.info(`[ytaf] hook-started ${configKey}`);
  } catch (err) {
    console.warn(`[ytaf] hook-failed ${configKey}:`, err);
  }
}

function startDebugOverlay() {
  if (typeof __YTAF_DEBUG__ === 'undefined' || !__YTAF_DEBUG__) {
    return;
  }

  try {
    require('./debug-overlay.js').userScriptStartDebugOverlay();
    console.info('[ytaf] Debug overlay started');
  } catch (err) {
    console.warn('[ytaf] Failed to start debug overlay:', err);
  }
}

export async function startUserScript() {
  console.info('[ytaf] startUserScript begin');

  try {
    handleInitialLaunch();
  } catch (err) {
    console.warn('[ytaf] Failed to apply startup page:', err);
  }

  try {
    window.__ytafChapters = installChapterPanel({
      win: window, t: key => langText('ui', key)
    });
  } catch (err) {
    console.warn('[ytaf] Could not initialize chapters', err);
  }

  try {
    userScriptStartUI();
    if (window.__ytafVideoQueue) {
      window.__ytafVideoQueue.start(showNotification);
      const queue = window.__ytafVideoQueue;
      const queuePanel = installQueuePanel({ win: window, queue, t: queueText });
      const source = createDiscoverSource({
        win: window, t: discoverText, readConfig: configRead, onProfileChange: () => discover.close()
      });
      const discover = createDiscoverPanel({
        win: window, doc: document, t: discoverText, focused: () => queue.entryFocused('discover'),
        play: queue.playDiscovered, load: source.load
      });
      queue.bindDiscover({
        preview() { queuePanel.close(); discover.preview(); },
        close: discover.close,
        isPrefetch: source.isPrefetch
      });
    }
    installDeArrow();
    const client = createOembedClient({
      win: window,
      isEnabled: () => configRead('enableOriginalVideoTitles') || configRead('enableAiSList')
    });
    const lookups = { readConfig: configRead, doc: document, win: window, client };
    installOriginalVideoTitles(lookups);
    installAiSListTiles({ ...lookups, isListedHandle });
    userScriptStartShortsBlockUI();
    userScriptStartSponsoredQrCodeUI();
    userScriptStartOledBlackTheme();
    userScriptStartEndscreenCards();
    userScriptStartOnScreenClock();
    userScriptStartVisualizerAutoStart();
    installVoiceImeHint(window, document, {
      getMessage: () => langText('ui', 'voiceImeFallbackHint')
    });
    if (
      installQualityPreference(window, () =>
        configRead('qualityPreference')
      )
    ) {
      console.info('[ytaf] quality preference controller installed');
    }
    installAutoSubtitles(window, () => configRead('subtitleMode'),
      createAutoSubtitleAccess(document));
    startDebugOverlay();
    console.info('[ytaf] UI started');
  } catch (err) {
    console.warn('[ytaf] Failed to start UI:', err);
  }

  try {
    startOptionalHook('enableAdBlock', userScriptStartAdBlock);
    userScriptStartSponsorBlock();
    startOptionalHook('enableReturnYouTubeDislike', userScriptStartReturnYouTubeDislike);
    console.info('[ytaf] All hooks loaded successfully');
  } catch (err) {
    console.warn('[ytaf] Failed loading hooks:', err);
  }
}

// Global error handlers to catch unhandled errors
window.addEventListener('error', (event) => {
  console.error('[ytaf] Global error:', event.error || event.message);
});

window.addEventListener('unhandledrejection', (event) => {
  console.error('[ytaf] Unhandled promise rejection:', event.reason);
});

// Start the user script and catch any top-level errors
startUserScript().catch((err) => {
  console.error('[ytaf] startUserScript() error:', err);
});
