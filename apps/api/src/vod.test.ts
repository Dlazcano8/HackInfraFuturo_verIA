import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import type { Env } from './env.js';
import {
  assertPlayableSource,
  isYouTubeMediaUrl,
  pickVodTracks,
  VodError,
  youtubeVideoId,
  type VodFormat,
  type VodSource,
} from './vod.js';

const baseEnv: Env = {
  NODE_ENV: 'test',
  PORT: 3001,
  VERIA_DATA_SOURCE: 'files',
  CORS_ORIGIN: 'http://localhost:5173',
  LLM_PROVIDER: 'mistral',
  EMBEDDING_PROVIDER: 'placeholder',
};

const videoId = 'dQw4w9WgXcQ';

function source(overrides: Partial<VodSource> = {}): VodSource {
  return {
    videoId,
    title: 'Never Gonna Give You Up',
    durationSec: 212,
    video: { url: 'https://rr.googlevideo.com/videoplayback?id=v', contentType: 'video/mp4' },
    audio: { url: 'https://rr.googlevideo.com/videoplayback?id=a', contentType: 'audio/mp4' },
    ...overrides,
  };
}

describe('youtubeVideoId', () => {
  it('reads a watch url, a short link and a bare id', () => {
    assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30'), videoId);
    assert.equal(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ'), videoId);
    assert.equal(youtubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), videoId);
    assert.equal(youtubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), videoId);
    assert.equal(youtubeVideoId(`  ${videoId}  `), videoId);
  });

  it('rejects anything that is not a youtube video', () => {
    assert.equal(youtubeVideoId('https://vimeo.com/123456789'), null);
    assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=short'), null);
    assert.equal(youtubeVideoId('no es un enlace'), null);
  });
});

describe('pickVodTracks', () => {
  const formats: VodFormat[] = [
    {
      mimeType: 'video/webm; codecs="vp9"',
      height: 360,
      bitrate: 100,
      hasAudio: false,
      hasVideo: true,
      url: 'https://rr.googlevideo.com/v.webm',
    },
    {
      mimeType: 'video/mp4; codecs="avc1.4D401E"',
      height: 720,
      bitrate: 400,
      hasAudio: false,
      hasVideo: true,
      url: 'https://rr.googlevideo.com/720',
    },
    {
      mimeType: 'video/mp4; codecs="avc1.4D401E"',
      height: 360,
      bitrate: 200,
      durationMs: 90_000,
      hasAudio: false,
      hasVideo: true,
      url: 'https://rr.googlevideo.com/360',
    },
    {
      mimeType: 'audio/webm; codecs="opus"',
      bitrate: 160,
      hasAudio: true,
      hasVideo: false,
      url: 'https://rr.googlevideo.com/opus',
    },
    {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      bitrate: 48,
      hasAudio: true,
      hasVideo: false,
      url: 'https://rr.googlevideo.com/low',
    },
    {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      bitrate: 128,
      hasAudio: true,
      hasVideo: false,
      url: 'https://rr.googlevideo.com/high',
    },
    {
      mimeType: 'video/mp4; codecs="avc1.4D401E"',
      height: 360,
      bitrate: 10,
      hasAudio: false,
      hasVideo: true,
    },
  ];

  it('prefers 360p avc video and the clearest aac audio', () => {
    const picked = pickVodTracks(formats);
    assert.equal(picked?.video.url, 'https://rr.googlevideo.com/360');
    assert.equal(picked?.video.contentType, 'video/mp4; codecs="avc1.4D401E"');
    assert.equal(picked?.audio.url, 'https://rr.googlevideo.com/high');
    assert.equal(picked?.audio.contentType, 'audio/mp4; codecs="mp4a.40.2"');
    assert.equal(picked?.durationSec, 90);
  });

  it('returns nothing when the video has no playable aac track', () => {
    assert.equal(
      pickVodTracks(formats.filter((format) => !format.mimeType.includes('audio/mp4'))),
      null,
    );
  });

  it('on a tie, keeps the taller video', () => {
    const picked = pickVodTracks([
      {
        mimeType: 'video/mp4; codecs="avc1"',
        height: 240,
        hasAudio: false,
        hasVideo: true,
        url: 'https://rr.googlevideo.com/240',
      },
      {
        mimeType: 'video/mp4; codecs="avc1"',
        height: 480,
        hasAudio: false,
        hasVideo: true,
        url: 'https://rr.googlevideo.com/480',
      },
      {
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        bitrate: 96,
        hasAudio: true,
        hasVideo: false,
        url: 'https://rr.googlevideo.com/a',
      },
    ]);
    assert.equal(picked?.video.url, 'https://rr.googlevideo.com/480');
  });
});

describe('youtube media urls', () => {
  it('only accepts https googlevideo hosts', () => {
    assert.equal(isYouTubeMediaUrl('https://rr3.sn.googlevideo.com/videoplayback?id=1'), true);
    assert.equal(isYouTubeMediaUrl('http://rr.googlevideo.com/videoplayback'), false);
    assert.equal(isYouTubeMediaUrl('https://evil.example/video.mp4'), false);
    assert.equal(isYouTubeMediaUrl('not a url'), false);
  });

  it('refuses to play a source that leaves googlevideo', () => {
    assert.throws(
      () => assertPlayableSource(source({ video: { url: 'https://evil.example/v.mp4', contentType: 'video/mp4' } })),
      (err: unknown) => err instanceof VodError && err.status === 502,
    );
  });
});

describe('VOD feed routes', () => {
  let app: FastifyInstance;
  let requested: { url: string; range: string | null } | null;

  before(async () => {
    requested = null;
    app = await buildApp(baseEnv, {
      resolveVod: async (id) => {
        assert.equal(id, videoId);
        return source();
      },
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        requested = { url: String(input), range: headers.get('range') };
        return new Response('ftyp', {
          status: 206,
          headers: {
            'content-type': 'video/mp4',
            'content-range': 'bytes 0-3/99',
            'content-length': '4',
          },
        });
      },
    });
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it('rejects a url that is not a youtube video', async () => {
    const res = await app.inject({ method: 'GET', url: '/vod/resolve?url=https%3A%2F%2Fvimeo.com%2F1' });
    assert.equal(res.statusCode, 400);
  });

  it('returns the title for a youtube url', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/vod/resolve?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ',
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), {
      videoId,
      title: 'Never Gonna Give You Up',
      durationSec: 212,
      videoType: 'video/mp4',
      audioType: 'audio/mp4',
    });
  });

  it('proxies a ranged googlevideo request', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/vod/${videoId}/media?track=video`,
      headers: { range: 'bytes=0-3' },
    });
    assert.equal(res.statusCode, 206);
    assert.equal(res.headers['content-type'], 'video/mp4');
    assert.equal(res.headers['content-range'], 'bytes 0-3/99');
    assert.equal(res.body, 'ftyp');
    assert.equal(requested?.url, 'https://rr.googlevideo.com/videoplayback?id=v');
    assert.equal(requested?.range, 'bytes=0-3');
  });

  it('does not fetch a stream outside googlevideo', async () => {
    const blocked = await buildApp(baseEnv, {
      resolveVod: async () => source({ audio: { url: 'https://evil.example/a.mp4', contentType: 'audio/mp4' } }),
      fetch: async () => {
        throw new Error('fetch should not run');
      },
    });
    try {
      const res = await blocked.inject({
        method: 'GET',
        url: `/vod/${videoId}/media?track=audio`,
      });
      assert.equal(res.statusCode, 502);
      assert.equal(res.json().error, 'El stream del video no es válido.');
    } finally {
      await blocked.close();
    }
  });
});
