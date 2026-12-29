import { describe, expect, it, vi } from 'vitest';
import { isWebGLSupported } from '../webgl';

function fakeDoc(getContext: (id: string) => unknown): Document {
  return {
    createElement: () => ({ getContext }),
  } as unknown as Document;
}

describe('isWebGLSupported', () => {
  it('returns true when webgl2 context is available', () => {
    const doc = fakeDoc((id) => (id === 'webgl2' ? {} : null));
    expect(isWebGLSupported(doc)).toBe(true);
  });

  it('returns true when only webgl context is available', () => {
    const doc = fakeDoc((id) => (id === 'webgl' ? {} : null));
    expect(isWebGLSupported(doc)).toBe(true);
  });

  it('returns true when only experimental-webgl context is available', () => {
    const doc = fakeDoc((id) => (id === 'experimental-webgl' ? {} : null));
    expect(isWebGLSupported(doc)).toBe(true);
  });

  it('returns false when no WebGL context can be created', () => {
    const doc = fakeDoc(() => null);
    expect(isWebGLSupported(doc)).toBe(false);
  });

  it('returns false when getContext throws an error', () => {
    const doc = fakeDoc(() => {
      throw new Error('GL_VENDOR = Disabled');
    });
    expect(isWebGLSupported(doc)).toBe(false);
  });

  it('returns false in non-browser environment without document', () => {
    const spy = vi.stubGlobal('document', undefined);
    try {
      expect(isWebGLSupported()).toBe(false);
    } finally {
      spy.unstubAllGlobals();
    }
  });
});
