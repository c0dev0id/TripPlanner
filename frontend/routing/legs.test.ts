import { describe, expect, it } from 'vitest';
import type { LngLat, RoutedLeg, RoutedRoute, Track } from '../model/trip';
import { encodePolyline } from './polyline';
import { fileLegKeys, legCoordinates, legKey, legState, nextMissingLeg, pointCount, pruneLegs, roundLngLat, routeDistance, routeLegs, routeLine, routePositions } from './legs';

const routed = (geometry: string, distanceM = 1000): RoutedLeg => ({ geometry, distanceM, durationS: 60 });

const route = (id: string, points: [number, number][], legs: Record<string, RoutedLeg> = {}): RoutedRoute => ({
  id,
  name: '',
  kind: 'routed',
  profile: 'bicycle',
  highways: 'allow',
  optional: false,
  color: null,
  points: points.map((lngLat, i) => ({ id: `${id}${i}`, lngLat })),
  legs,
});

describe('legs', () => {
  it('builds keys from profile and coordinates', () => {
    expect(legKey({ profile: 'motorcycle', highways: 'avoid' }, [11.5, 48.1], [11.6, 48.2])).toBe('motorcycle:avoid/11.5,48.1;11.6,48.2');
    expect(legKey({ profile: 'motorcycle', highways: 'allow' }, [11, 48], [0.000001, -0])).toBe('motorcycle:allow/11,48;0.000001,0');
  });

  it('needs one leg per pair of consecutive points', () => {
    expect(routeLegs(route('r', [[1, 1]]))).toEqual([]);
    expect(
      routeLegs(
        route('r', [
          [1, 1],
          [2, 2],
          [3, 3],
        ]),
      ).map((l) => l.kind === 'road' && l.key),
    ).toEqual(['bicycle:allow/1,1;2,2', 'bicycle:allow/2,2;3,3']);
  });

  it('drops cached legs that are no longer needed', () => {
    const r = route(
      'r',
      [
        [1, 1],
        [2, 2],
      ],
      { 'bicycle:allow/1,1;2,2': routed('a'), 'bicycle:allow/2,2;3,3': routed('b'), 'motorcycle:allow/1,1;2,2': routed('c') },
    );
    expect(pruneLegs(r)).toEqual({ 'bicycle:allow/1,1;2,2': routed('a') });
  });

  it('finds the next missing leg, skipping cached and failed ones', () => {
    const r = route(
      'r',
      [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 4],
      ],
      { 'bicycle:allow/1,1;2,2': routed('a') },
    );
    const failed = new Set(['bicycle:allow/2,2;3,3']);
    expect(nextMissingLeg([r], failed)).toMatchObject({ routeId: 'r', key: 'bicycle:allow/3,3;4,4', from: [3, 3], to: [4, 4] });
    expect(
      nextMissingLeg(
        [
          route(
            'done',
            [
              [1, 1],
              [2, 2],
            ],
            { 'bicycle:allow/1,1;2,2': routed('a') },
          ),
        ],
        new Set(),
      ),
    ).toBeUndefined();
  });

  it('serves the preferred routes first', () => {
    const a = route('a', [
      [1, 1],
      [2, 2],
    ]);
    const b = route('b', [
      [5, 5],
      [6, 6],
    ]);
    expect(nextMissingLeg([a, b], new Set(), new Set(['b']))?.routeId).toBe('b');
    expect(nextMissingLeg([a, b], new Set())?.routeId).toBe('a');
  });

  it('rounds coordinates to six decimals', () => {
    expect(roundLngLat([11.12345678, -48.98765432])).toEqual([11.123457, -48.987654]);
  });
});

const decode = (geometry: string): LngLat[] => JSON.parse(geometry);
const tour: RoutedRoute = {
  ...route('t', [
    [1, 1],
    [2, 2],
    [3, 3],
  ]),
  profile: 'motorcycle',
  highways: 'allow',
  legs: { 'motorcycle:allow/1,1;2,2': routed('[[1,1],[1.5,1.2],[2,2]]'), 'motorcycle:allow/2,2;3,3': routed('[[2,2],[2.5,2.8],[3,3]]') },
};

describe('legCoordinates', () => {
  it('draws a routed leg along its geometry and the others straight', () => {
    const [first, second] = routeLegs(tour);
    expect(legCoordinates(tour, first!, decode)).toEqual([
      [1, 1],
      [1.5, 1.2],
      [2, 2],
    ]);
    const partial = { ...tour, legs: { 'motorcycle:allow/1,1;2,2': routed('[[1,1],[1.5,1.2],[2,2]]') } };
    expect(legCoordinates(partial, second!, decode)).toEqual([
      [2, 2],
      [3, 3],
    ]);
  });

  it('draws a straight leg as its two ends, whatever is cached for it', () => {
    const points = tour.points.map((p, i) => (i === 1 ? { ...p, straight: true } : p));
    const straight = { ...tour, points };
    expect(legCoordinates(straight, routeLegs(straight)[0]!, decode)).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});

describe('routeLine', () => {
  it('joins the legs, each along the road where it is routed, without doubling the points between them', () => {
    const r = route(
      'r',
      [
        [1, 1],
        [2, 2],
        [3, 3],
      ],
      { 'bicycle:allow/1,1;2,2': routed(encodePolyline([[1, 1], [1.5, 1.2], [2, 2]])) },
    );
    expect(routeLine(r)).toEqual([
      [1, 1],
      [1.5, 1.2],
      [2, 2],
      [3, 3],
    ]);
    expect(routeLine(route('r', [[1, 1]]))).toEqual([]);
  });
});

describe('routeDistance', () => {
  it('adds routed lengths and counts other legs as the crow flies', () => {
    expect(routeDistance(tour)).toBe(2000);
    const partial = { ...tour, legs: { 'motorcycle:allow/1,1;2,2': routed('[[1,1],[2,2]]', 500) } };
    // 2,2 to 3,3 is about 157 km on the sphere.
    expect(routeDistance(partial)).toBeCloseTo(500 + 157_000, -4);
  });
});

describe('a route measured here and on the server', () => {
  // The same route and track, and the same figures, as tests/Export/RouteGeometryTest.php: the server tells the lengths of days of trips that are not open.
  it('comes to the same length', () => {
    const points = [
      { id: 'a', lngLat: [1, 1] as LngLat },
      { id: 'b', lngLat: [2, 2] as LngLat },
      { id: 'c', lngLat: [3, 3] as LngLat, straight: true },
      { id: 'd', lngLat: [4, 4] as LngLat },
    ];
    const legs = { 'motorcycle:allow/1,1;2,2': routed('', 1000), 'motorcycle:allow/2,2;3,3': routed('', 5) };
    expect(routeDistance({ ...route('r', []), profile: 'motorcycle', points, legs })).toBeCloseTo(315_283.763, 3);
    const south: Track = { id: 't1', name: '', kind: 'track', profile: 'motorcycle', optional: false, color: null, line: '_y}eyA_sxvT~hbE~s`B~hbE~s`B' };
    expect(routeDistance(south)).toBeCloseTo(23_487.286, 3);
  });
});

describe('straight legs', () => {
  const r = route('s', [
    [1, 1],
    [2, 2],
    [3, 3],
  ]);
  r.points[1]!.straight = true;

  it('are marked by the point they lead to', () => {
    expect(routeLegs(r).map((l) => l.kind)).toEqual(['straight', 'road']);
  });

  it('are never routed', () => {
    expect(nextMissingLeg([r], new Set())).toMatchObject({ key: 'bicycle:allow/2,2;3,3' });
    expect(nextMissingLeg([{ ...r, legs: { 'bicycle:allow/2,2;3,3': routed('b') } }], new Set())).toBeUndefined();
  });

  it('keep no cached geometry', () => {
    expect(pruneLegs({ ...r, legs: { 'bicycle:allow/1,1;2,2': routed('a'), 'bicycle:allow/2,2;3,3': routed('b') } })).toEqual({ 'bicycle:allow/2,2;3,3': routed('b') });
  });
});

describe('legState', () => {
  it('tells routed, straight, pending and failed legs apart', () => {
    const r = route(
      's',
      [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 4],
      ],
      { 'bicycle:allow/1,1;2,2': routed('a') },
    );
    r.points[3]!.straight = true;
    expect(routeLegs(r).map((leg) => legState(r, leg, new Set(['bicycle:allow/2,2;3,3'])))).toEqual(['routed', 'failed', 'straight']);
    expect(legState(r, routeLegs(r)[1]!, new Set())).toBe('pending');
  });
});

describe('fileLegKeys', () => {
  it('names the legs that run along a way read from a file, which has no riding time', () => {
    const points: [number, number][] = [[1, 1], [2, 2], [3, 3]];
    const [first, second] = routeLegs(route('r', points)).map((leg) => (leg.kind === 'road' ? leg.key : ''));
    const fromFile: RoutedLeg = { ...routed('ab'), durationS: null };
    expect(fileLegKeys(route('r', points, { [first!]: fromFile, [second!]: fromFile }))).toEqual([first, second]);
    expect(fileLegKeys(route('r', points, { [first!]: fromFile, [second!]: routed('bc') }))).toEqual([first]);
    // A leg the route no longer has, and a leg not routed yet, are not named.
    expect(fileLegKeys(route('r', points, { 'bicycle:allow/9,9;8,8': fromFile }))).toEqual([]);
    expect(fileLegKeys({ id: 't', name: '', kind: 'track', profile: 'bicycle', optional: false, color: null, line: '' })).toEqual([]);
  });
});

describe('tracks', () => {
  const line: LngLat[] = [
    [11, 48],
    [11.001, 48],
    [11.002, 48.001],
  ];
  const track: Track = { id: 't', name: '', kind: 'track', profile: 'motorcycle', optional: false, color: null, line: encodePolyline(line) };

  it('are one leg along their line, drawn as a track and never routed', () => {
    const legs = routeLegs(track);
    expect(legs.map((l) => l.kind)).toEqual(['track']);
    expect(legCoordinates(track, legs[0]!)).toEqual(line);
    expect(legState(track, legs[0]!, new Set())).toBe('track');
    expect(nextMissingLeg([track], new Set())).toBeUndefined();
  });

  it('measure along their line and count its points', () => {
    // 0.001° of longitude at 48° north is about 74.4 m, of latitude 111.2 m: 74.4 m, then 133.8 m.
    expect(routeDistance(track)).toBeCloseTo(74.4 + 133.8, 0);
    expect(pointCount(track)).toBe(3);
    expect(routePositions(track)).toEqual(line);
  });
});
