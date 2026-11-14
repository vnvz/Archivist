import { describe, expect, it } from 'bun:test';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('padrões: só API, sem CORS', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.webDistPath).toBeNull();
    expect(config.corsOrigin).toBeNull();
  });

  it('WEB_DIST_PATH e CORS_ORIGIN', () => {
    const config = loadConfig({
      WEB_DIST_PATH: ' ../web/dist ',
      CORS_ORIGIN: 'https://deck.exemplo.com/',
    });
    expect(config.webDistPath).toBe('../web/dist');
    expect(config.corsOrigin).toBe('https://deck.exemplo.com');
  });

  it('CORS_ORIGIN precisa ser uma origem', () => {
    expect(() => loadConfig({ CORS_ORIGIN: 'deck.exemplo.com' })).toThrow();
    expect(() => loadConfig({ CORS_ORIGIN: 'https://deck.exemplo.com/app' })).toThrow();
  });
});
