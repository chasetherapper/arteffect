import { describe, expect, it } from 'vitest';
import { matchExisting } from '../src/paths.js';

describe('matchExisting', () => {
  const files = ['q3.html', 'src/index.html', 'src/app.js', 'index.html'];
  it('keeps a path the exhibit already has', () => {
    expect(matchExisting('src/index.html', files)).toBe('src/index.html');
  });
  it('maps a copy under an output folder back to the existing file', () => {
    expect(matchExisting('q3/q3.html', files)).toBe('q3.html');
    expect(matchExisting('q3-revenue-d90f82/src/app.js', files)).toBe('src/app.js');
    expect(matchExisting('out/src/index.html', files)).toBe('src/index.html');
  });
  it('leaves genuinely new files alone', () => {
    expect(matchExisting('notes/readme.md', files)).toBe('notes/readme.md');
    expect(matchExisting('xq3.html', files)).toBe('xq3.html');
  });
});
