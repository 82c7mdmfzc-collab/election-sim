/** One emblem per signature ability, on a 24-unit grid. `s` parts are stroked, `f` parts filled. */
export interface EmblemArt { f?: string; s?: string }
export const EMBLEMS: Record<string, EmblemArt> = {
  // Stadium Rally: a megaphone in full cry
  trump: { f: 'M3 9v6h4l9 5V4L7 9z', s: 'M18.500 8.500c1.600 2 1.600 5 0 7M21 6c2.700 3.500 2.700 8.500 0 12' },
  // Saloon Bar Tour: a full pint
  farage: { f: 'M5 8h11l-1 14H6zM4.500 7C4 4.500 6 3 8 3.800 9.500 1.500 13 1.800 13.800 4 15.800 3.600 17 5.200 16.500 7z', s: 'M16.500 10.500h2.200c1.500 0 2.300 1 2.200 2.500l-.3 2.500c-.2 1.500-1 2.300-2.400 2.300h-2' },
  // House United: one roof over everyone
  lincoln: { f: 'M12 2 1.500 9.500V12h21V9.500zM4 13.500h2.500V19H4zM8.500 13.500H11V19H8.500zM13 13.500h2.500V19H13zM17.500 13.500H20V19h-2.500zM2.500 20h19v2.200h-19z' },
  // Delaware Crossing: a boat with its flag up
  washington: { f: 'M1.500 13.500h21L19 18.500H5zM11 2h1.700v11H11zM12.700 2.500 20 5l-7.300 3z', s: 'M1.500 21.500c2 0 2-1.200 4.200-1.200s2.200 1.200 4.200 1.200 2.200-1.200 4.200-1.200 2.200 1.200 4.200 1.200 2.200-1.200 4.200-1.200' },
  // Coalition Call: every line lit at once
  harris: { f: 'M6.500 2.500 10 3l1 5-2.300 1.800c1 2.300 2.700 4 5 5L15.500 12.500l5 1.200.5 3.500c0 2.300-1.800 4-4 4C9.500 20.700 3.500 14 3 7c0-2.500 1.500-4.500 3.500-4.500z', s: 'M14 6.500a4 4 0 0 1 3.500 3.500M14.500 2.500a8 8 0 0 1 7 7' },
  // Budget Review: the red box
  starmer: { f: 'M2 8h20v5h-7.500v-1h-5v1H2zM2 14.500h7.500v1.500h5v-1.500H22V21H2z', s: 'M8 8V5.200C8 4.500 8.500 4 9.200 4h5.600c.7 0 1.200.5 1.200 1.200V8' },
  // Scranton Stand: a wall that stays up
  joe_biden: { f: 'M2 21V8h3v3h3V6h3v5h2V6h3v5h3V8h3v13h-7v-5h-6v5z' },
  // Morning Broadcast: sunrise over the airwaves
  ronald_reagan: { f: 'M4.500 16a7.500 7.500 0 0 1 15 0zM1.500 18h21v2.300h-21z', s: 'M12 2.500v3M4 5.500l2 2.200M20 5.500l-2 2.200M1 12h2.500M23 12h-2.500' },
  // Whistle-Stop Blitz: the train, head on
  tooley: { f: 'M10 1h4v2h-4zM6 3.500h12l1 11.500H5zM8.500 6v4h7V6zM3.500 16.500h17v2h-17zM6 22.500l2-3h8l2 3z' },
  // New Frontier: a rocket away
  jfk: { f: 'M12 1c3.600 3 4.800 7 4.300 11.500L19.500 16v4L15 17.500H9L4.500 20v-4l3.200-3.500C7.200 8 8.400 4 12 1zM12 7.200a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM10 19h4l-2 4.500z' },
};
