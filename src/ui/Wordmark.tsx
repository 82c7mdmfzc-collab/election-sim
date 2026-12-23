/** ELECTOR. The E is three result bars of different lengths; on its own it is the app's mark. */
export const Mark = ({ size = 24 }: { size?: number }) => (
  <svg className="mark" width={size * 0.8} height={size} viewBox="0 0 16 20" aria-hidden><path d="M0 0h16v5.200H0zM0 7.400h9.500v5.200H0zM0 14.800h13v5.200H0z" fill="currentColor" /></svg>
);
export const Wordmark = ({ size = 22 }: { size?: number }) => (
  <span className="wordmark" role="img" aria-label="Elector" style={{ fontSize: size / 0.7 }}><Mark size={size} /><span aria-hidden>LECTOR</span></span>
);
