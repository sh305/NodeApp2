import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Dimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { BASE_URL } from '../api/client';
import { SVGA_PLAYER_JS } from '../assets/svgaPlayerLib';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * SvgaGiftPlayer
 * Full-screen hardware-accelerated 3D SVGA animation player
 * Powered by locally bundled svgaplayerweb inside a transparent WebView.
 */
export default function SvgaGiftPlayer({
  visible = false,
  svgaUrl = '',
  playKey = '',
  onFinish = null,
  onError = null,
}) {
  const timeoutRef = useRef(null);
  const finishedRef = useRef(false);

  const resolvedBaseUrl = BASE_URL || 'https://nodeapp2-yl8c.onrender.com';
  const targetUrl = svgaUrl
    ? svgaUrl.startsWith('http://') || svgaUrl.startsWith('https://')
      ? svgaUrl
      : `${resolvedBaseUrl}${svgaUrl.startsWith('/') ? '' : '/'}${svgaUrl}`
    : '';

  const completePlayback = (isError = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (isError && onError) onError();
    if (onFinish) onFinish();
  };

  useEffect(() => {
    finishedRef.current = false;
    if (visible && targetUrl) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      // Allow up to 20s for network download & parsing before loaded confirmation arrives
      timeoutRef.current = setTimeout(() => {
        completePlayback(true);
      }, 20000);
    } else if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [visible, targetUrl, playKey]);

  if (!visible || !targetUrl) return null;

  const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: transparent !important;
    }
    #canvas {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: transparent !important;
    }
  </style>
  <script>${SVGA_PLAYER_JS}</script>
</head>
<body>
  <div id="canvas"></div>
  <script>
    (function() {
      function postMsg(obj) {
        try {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify(obj));
          }
        } catch (err) {}
      }

      window.onerror = function(msg) {
        postMsg({ type: 'error', error: String(msg || 'Script error') });
      };

      function startSvga() {
        try {
          if (typeof SVGA === 'undefined') {
            postMsg({ type: 'error', error: 'SVGA library unavailable' });
            return;
          }
          var player = new SVGA.Player('#canvas');
          var parser = new SVGA.Parser('#canvas');
          player.loops = 1;
          player.clearsAfterStop = true;
          player.setContentMode('AspectFit');

          player.onFinished(function() {
            postMsg({ type: 'finished' });
          });

          parser.load(${JSON.stringify(targetUrl)}, function(videoItem) {
            var fps = (videoItem && videoItem.FPS) ? videoItem.FPS : 12;
            var frames = (videoItem && videoItem.frames) ? videoItem.frames : 48;
            var durationMs = Math.ceil((frames / Math.max(1, fps)) * 1000);
            postMsg({ type: 'loaded', durationMs: durationMs });
            player.setVideoItem(videoItem);
            player.startAnimation();
          }, function(err) {
            postMsg({ type: 'error', error: String(err || 'Failed to parse SVGA') });
          });
        } catch (e) {
          postMsg({ type: 'error', error: e && e.message ? e.message : String(e) });
        }
      }

      if (document.readyState === 'complete') {
        requestAnimationFrame(startSvga);
      } else {
        window.addEventListener('load', function() {
          requestAnimationFrame(startSvga);
        });
      }
    })();
  </script>
</body>
</html>`;

  return (
    <View style={styles.container} pointerEvents="none">
      <WebView
        key={`${targetUrl}_${playKey}`}
        originWhitelist={['*']}
        source={{ html: htmlContent, baseUrl: resolvedBaseUrl }}
        style={styles.webView}
        containerStyle={styles.containerStyle}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        mixedContentMode="always"
        allowFileAccess={true}
        allowUniversalAccessFromFileURLs={true}
        mediaPlaybackRequiresUserAction={false}
        androidHardwareAccelerationDisabled={false}
        scalesPageToFit={false}
        scrollEnabled={false}
        bounces={false}
        onError={() => completePlayback(true)}
        onHttpError={() => completePlayback(true)}
        onMessage={(event) => {
          try {
            const data = JSON.parse(event.nativeEvent.data);
            if (data.type === 'loaded') {
              if (timeoutRef.current) clearTimeout(timeoutRef.current);
              const animDuration = Number(data.durationMs) || 5000;
              timeoutRef.current = setTimeout(() => {
                completePlayback(false);
              }, Math.max(7000, animDuration + 3500));
            } else if (data.type === 'finished') {
              completePlayback(false);
            } else if (data.type === 'error') {
              completePlayback(true);
            }
          } catch (e) {
            completePlayback(true);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  containerStyle: {
    flex: 1,
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    backgroundColor: 'transparent',
  },
  webView: {
    flex: 1,
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    backgroundColor: 'transparent',
    opacity: 0.99,
  },
});
