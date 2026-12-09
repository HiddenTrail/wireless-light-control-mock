// Approximate display colours for the visualisation. Not colorimetrically accurate.
export function cctToRgb(kelvin) {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))));
}

export function lightRgb(profile, state) {
  if (!state.on) return [0, 0, 0];
  let rgb = [255, 244, 229];
  if (profile === 'tw' && state.cct) rgb = cctToRgb(state.cct);
  if (profile === 'rgb' && state.rgb) rgb = [state.rgb.r, state.rgb.g, state.rgb.b];
  const k = state.level / 100;
  return rgb.map((v) => Math.round(v * k));
}

// CSS colour for a swatch: dark grey when off, otherwise the colour scaled by brightness.
export function lightCss(profile, state) {
  if (!state.on) return 'rgb(42,42,46)';
  const base = 42;
  const [r, g, b] = lightRgb(profile, state);
  return `rgb(${Math.max(base, r)},${Math.max(base, g)},${Math.max(base, b)})`;
}
