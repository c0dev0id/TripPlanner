import { t } from '../i18n/t';
import { batch, createMemo, createRoot, createSelector, createSignal } from 'solid-js';
import { losesParts } from '../model/journalDocument';
import { newId, withChanges, type Day, type LngLat, type Route, type RoutedLeg, type RoutedRoute, type Stop, type Trip } from '../model/trip';
import * as dayEdit from '../routing/dayEdit';
import { fileLegKeys, roundLngLat } from '../routing/legs';
import * as routeEdit from '../routing/routeEdit';
import { daySequence, type SequenceEntry } from '../routing/sequence';
import { dayTimeline, type DayTimeline } from '../routing/timeline';
import { askChoice } from '../ui/confirm';
import { History } from './history';

/**
 * The open trip, as an immutable value: each edit replaces it with the result of a pure
 * edit, which shares every part it leaves unchanged. All writes go through the actions
 * below: edits with a label are undo steps, every content change counts for the autosave,
 * and positions are rounded here, so that the document never holds a coordinate the leg
 * keys cannot agree on.
 */

const [openTrip, setOpenTrip] = createSignal<Trip>();
export { openTrip };

/** The open trip's id; it changes only when another trip opens, not with each edit. */
export const openTripId: () => number | undefined = createRoot(() => createMemo(() => openTrip()?.id));

const [selectedDayId, setSelectedDayId] = createSignal<string>();
export { selectedDayId };

/** The route taken up, of the selected day; none while the day is only shown. */
const [activeRouteId, setActiveRouteId] = createSignal<string>();
export { activeRouteId };

/** Whether the route is the one taken up; only the rows a change concerns hear of it. */
export const isRouteActive: (id: string) => boolean = createRoot(() => createSelector(activeRouteId));

/** The route being edited: the one taken up, in a trip. A collection's is looked at, not edited. */
export const editingRouteId: () => string | undefined = createRoot(() => createMemo(() => (openTrip()?.kind === 'trip' ? activeRouteId() : undefined)));

/**
 * Where the mark of the library's tree is: in the open trip, on its day that is shown or
 * on the trip itself where none is; on the trip looked at; or on a folder, which also
 * has it once the look has ended.
 */
const [mark, setMark] = createSignal<'trip' | 'look' | 'folder'>('trip');

/** Whether the day is shown and holds the mark. */
export const isDayMarked = (dayId: string): boolean => mark() === 'trip' && selectedDayId() === dayId;

/** Whether the open trip holds the mark, rather than its day that is shown, a trip looked at or a folder. */
export const isTripMarked = (): boolean => mark() === 'trip' && selectedDayId() === undefined;

/** Whether the mark is on the open trip or on its day. */
export const isMarkInTrip = (): boolean => openTrip() !== undefined && mark() === 'trip';

/** The trip looked at, while it holds the mark. */
export const markedLookId = (): number | undefined => (mark() === 'look' ? lookedTripId() : undefined);

/** Gives the mark to the open trip, which closes its day that is shown and ends a look. */
export function markTrip(): void {
  batch(() => {
    selectDay(undefined);
    markInOpenTrip();
  });
}

/** Gives the mark back to the open trip, to its day that is shown or to itself, and the map with it. */
export function markInOpenTrip(): void {
  batch(() => {
    setLooked(undefined);
    setMark('trip');
  });
}

/** Takes the mark from the open trip and its day, or from the trip looked at, for a folder; what is on the map stays. */
export const markFolder = (): void => void setMark('folder');

/** Shows a day on the map, which takes the mark and ends a look, or none; the route taken up is let go. No pane opens for it. */
export function selectDay(id: string | undefined): void {
  batch(() => {
    setSelectedDayId(id);
    if (id !== undefined) markInOpenTrip();
    setActiveRouteId(undefined);
  });
}

/**
 * Picks a day in its list: it is shown, or where it is shown already, takes the mark
 * back from a folder or a trip looked at. The pane of a day's contents follows while
 * it is open.
 */
export function pickDay(id: string): void {
  batch(() => {
    if (selectedDayId() !== id) selectDay(id);
    else markInOpenTrip();
    if (detailDayId() !== undefined) setDetailDayId(id);
  });
}

/** The selected day; it changes only when that day does. */
export const selectedDay: () => Day | undefined = createRoot(() => createMemo(() => openTrip()?.days.find((d) => d.id === selectedDayId())));

/** The days before and after the selected one. */
export function neighbourDays(): Day[] {
  const days = openTrip()?.days ?? [];
  const index = days.findIndex((d) => d.id === selectedDayId());
  return index < 0 ? [] : [days[index - 1], days[index + 1]].filter((d): d is Day => d !== undefined);
}

/** The selected day's stops and route points in riding order; computed once for the map and the panel. */
export const selectedSequence: () => SequenceEntry[] = createRoot(() =>
  createMemo(() => {
    const day = selectedDay();
    return day ? daySequence(day) : [];
  }),
);

/**
 * A trip that is looked at: drawn on the map as it was read, in the open trip's place,
 * without being open or edited; with `dayId`, that day of it alone. The open trip stays
 * open beside it, and whatever shows a day of the open trip ends the look.
 */
interface Looked {
  trip: Trip;
  dayId?: string;
}

const [looked, setLooked] = createSignal<Looked>();
export { looked };

/** Looks at a trip, or at a day of it, which takes the mark; the route taken up in the open trip is let go. */
export function lookAt(trip: Trip, dayId?: string): void {
  batch(() => {
    setActiveRouteId(undefined);
    setLooked({ trip, dayId });
    setMark('look');
  });
}

/** Puts the trip looked at as it was read again in the place of what was read before; nothing where another is looked at by now. */
export function refreshLook(trip: Trip): void {
  const look = looked();
  if (look?.trip.id === trip.id) setLooked({ ...look, trip });
}

export const endLook = (): void => void setLooked(undefined);

/** The id of the trip looked at; it changes only when another is looked at, not when the same is read again. */
export const lookedTripId: () => number | undefined = createRoot(() => createMemo(() => looked()?.trip.id));

/**
 * The day whose contents have a pane of their own: opened by the pad on the day's row,
 * and not the selected day by necessity, which is the one on the map. A click in the
 * pane makes it the selected one.
 */
const [detailDayId, setDetailDayId] = createSignal<string>();
export { detailDayId };

/** The one day of a trip that has no other: its contents are the trip's pane, in the place of a list of one day. */
export const onlyDay = (): Day | undefined => {
  const trip = openTrip();
  return trip?.kind === 'trip' && trip.days.length === 1 ? trip.days[0] : undefined;
};

/** The day in the pane of a day's contents, while the trip holds it: the one whose pad was pressed, or a trip's only day. */
export const detailDay: () => Day | undefined = createRoot(() => createMemo(() => onlyDay() ?? openTrip()?.days.find((d) => d.id === detailDayId())));

/** That day's stops and route points in riding order: the selected day's where it is that, and its own otherwise, whatever the selected day then does. */
export const detailSequence: () => SequenceEntry[] = createRoot(() => {
  const isSelected = createMemo(() => detailDay() === selectedDay());
  return createMemo(() => {
    if (isSelected()) return selectedSequence();
    const day = detailDay();
    return day ? daySequence(day) : [];
  });
});

/** That day's times, from its first stop with a time on. */
export const detailTimeline: () => DayTimeline | undefined = createRoot(() => createMemo(() => dayTimeline(detailSequence())));

/** Opens the pane of a day's contents, and shows the day on the map. */
export function openDetail(dayId: string): void {
  batch(() => {
    pickDay(dayId);
    setDetailDayId(dayId);
  });
}

export const closeDetail = (): void => void setDetailDayId(undefined);

/** Takes up a route of the selected day, which in a trip starts editing it, or lets go of the one taken up for undefined. */
export function takeUpRoute(id: string | undefined): void {
  setActiveRouteId(id);
}

/** Shows the route's day and takes the route up. */
export function takeUpRouteOf(dayId: string, routeId: string): void {
  batch(() => {
    if (selectedDayId() !== dayId) selectDay(dayId);
    setActiveRouteId(routeId);
  });
}

/** The route taken up, while its day holds it. */
const activeRoute = (): Route | undefined => selectedDay()?.routes.find((r) => r.id === activeRouteId());

export const editingRoute = (): Route | undefined => (editingRouteId() ? activeRoute() : undefined);

export function routeById(id: string): Route | undefined {
  for (const day of openTrip()?.days ?? []) {
    const route = day.routes.find((r) => r.id === id);
    if (route) return route;
  }
  return undefined;
}

/** Counts the content changes since the trip was loaded; the autosave follows it. */
const [changeCount, setChangeCount] = createSignal(0);
export { changeCount };

/** The trip before each edit; as trips are never changed in place, a step keeps the trip itself. */
const history = new History<Trip>();
const [historyVersion, setHistoryVersion] = createSignal(0);

/** Label of the edit that undo would revert (reactive). */
export function undoLabel(): string | undefined {
  historyVersion();
  return history.undoLabel;
}

/** Label of the edit that redo would repeat (reactive). */
export function redoLabel(): string | undefined {
  historyVersion();
  return history.redoLabel;
}

export function undo(): void {
  const current = openTrip();
  if (current) restore(history.undo(current), current);
}

export function redo(): void {
  const current = openTrip();
  if (current) restore(history.redo(current), current);
}

/** Puts back an earlier trip; the version stays the current one, since saves are no edits. */
function restore(earlier: Trip | undefined, current: Trip): void {
  if (!earlier) return;
  batch(() => {
    setOpenTrip({ ...earlier, version: current.version });
    setHistoryVersion((v) => v + 1);
    setChangeCount((c) => c + 1);
    if (activeRouteId() && !activeRoute()) setActiveRouteId(undefined);
  });
}

/** The open trip as the server has it: as loaded, or as last saved. A save sends what differs from it. */
let saved: Trip | undefined;
export const savedTrip = (): Trip | undefined => saved;

/**
 * Where a trip is opened at: its day shown on the map, that day's route taken up, and
 * the day whose contents have their pane, which with `detailFirst` is the first day of
 * a trip of several where none is named.
 */
export interface OpenAt {
  dayId?: string;
  routeId?: string;
  detailDayId?: string;
  detailFirst?: boolean;
}

/** Opens a trip as loaded from the server, at the days `at` names or with none shown; nothing before it can be undone. */
export function loadTrip(loaded: Trip, at: OpenAt = {}): void {
  history.clear();
  saved = loaded;
  batch(() => {
    setOpenTrip(loaded);
    setHistoryVersion((v) => v + 1);
    setSelectedDayId(at.dayId);
    setDetailDayId(at.detailDayId ?? (at.detailFirst && loaded.days.length > 1 ? loaded.days[0]!.id : undefined));
    markInOpenTrip();
    setActiveRouteId(loaded.days.find((day) => day.id === at.dayId)?.routes.some((route) => route.id === at.routeId) ? at.routeId : undefined);
  });
}

/** Lets go of the open trip, and its panes with it. */
export function closeTrip(): void {
  history.clear();
  saved = undefined;
  batch(() => {
    setOpenTrip(undefined);
    setSelectedDayId(undefined);
    setDetailDayId(undefined);
    setActiveRouteId(undefined);
    setHistoryVersion((v) => v + 1);
  });
}

/** Counts the saves that took a day, a route or a stop off the trip: the server then linked the journal entries on it anew. */
const [partsLost, setPartsLost] = createSignal(0);
export { partsLost };

/** Records that a save stored `sent` as the version given; a save is no change. */
export function markSaved(sent: Trip, version: number): void {
  const current = openTrip();
  if (!current) return;
  if (saved && losesParts(saved, sent)) setPartsLost((n) => n + 1);
  saved = sent;
  setOpenTrip({ ...current, version });
}

/** The routes whose original way the user was asked about: none is asked about twice. */
const askedAbout = new Set<string>();

/** The routes of `current` that `next` changes and that had a leg along the way their file calculated which no route of `next` has any more. */
function losingOriginalWay(current: Trip, next: Trip): Route[] {
  const routes = next.days.flatMap((day) => day.routes);
  const after = new Map(routes.map((route) => [route.id, route] as const));
  let kept: Set<string> | undefined;
  return current.days
    .flatMap((day) => day.routes)
    .filter((route) => {
      const now = after.get(route.id);
      if (now === undefined || now === route) return false;
      const own = new Set(fileLegKeys(now));
      return fileLegKeys(route).some((key) => !own.has(key) && !(kept ??= new Set(routes.flatMap(fileLegKeys))).has(key));
    });
}

/**
 * Asks before the first edit that routes a route's original way again, which is then
 * lost: the way is kept as a track beside the route first, or the edit goes ahead
 * without, or it is left. The edit is made of the trip as it stands once the answer is
 * there.
 */
async function askAboutOriginalWay(routes: readonly Route[], change: (trip: Trip) => Trip, label: string): Promise<void> {
  const [without, keep] = [t('Discard original'), t('Keep as track')];
  const question =
    routes.length === 1
      ? t('“{name}” still follows the path from its file. This change reroutes it, and the original path is lost. Keep the original as a track?', { name: routes[0]!.name || t('Unnamed route') })
      : t('{n} routes still follow the paths from their files. This change reroutes them, and the original paths are lost. Keep the originals as tracks?', { n: routes.length });
  const answer = await askChoice(question, [without, keep]);
  if (answer === undefined) return;
  for (const route of routes) askedAbout.add(route.id);
  if (answer === keep) for (const route of routes) convertRouteToTrack(route.id);
  edit(change, label);
}

/** Applies a pure edit to the open trip; with a label it is an undo step, and asked about first where it loses a route's original way (see askAboutOriginalWay). */
function edit(change: (trip: Trip) => Trip, label?: string): void {
  const current = openTrip();
  if (!current) return;
  const next = change(current);
  if (next === current) return;
  const losing = label ? losingOriginalWay(current, next).filter((route) => !askedAbout.has(route.id)) : [];
  if (losing.length > 0) return void askAboutOriginalWay(losing, change, label!);
  batch(() => {
    if (label) {
      history.record(current, label);
      setHistoryVersion((v) => v + 1);
    }
    setOpenTrip(next);
    setChangeCount((c) => c + 1);
  });
}

/** Applies a pure edit to the selected day. */
function editDay(change: (trip: Trip, dayId: string) => Trip, label: string): void {
  const dayId = selectedDayId();
  if (dayId) edit((trip) => change(trip, dayId), label);
}

/** The trip with a stop changed, on whichever day it is. */
function withStopChanged(trip: Trip, stopId: string, change: Partial<Omit<Stop, 'id' | 'pointId'>>): Trip {
  const day = dayEdit.dayOfStop(trip, stopId);
  return day ? dayEdit.updateStop(trip, day.id, stopId, change) : trip;
}

/** Adds a route to a day, and takes it up where that is the selected day. */
export function addRoute(dayId: string): void {
  const id = newId();
  edit((trip) => dayEdit.addRoute(trip, dayId, id), t('Add route'));
  if (selectedDayId() === dayId && routeById(id)) setActiveRouteId(id);
}

/** Adds routes and stops read from a file to a day, as one step. */
export function addParts(dayId: string, parts: { routes: Route[]; stops: Stop[] }): void {
  edit((trip) => dayEdit.addParts(trip, dayId, parts, newId), t('Import file'));
}

/** Makes a route of stops of a day, which become its points, as one step to undo. */
export function makeRouteOfStops(stopIds: readonly string[]): void {
  const id = newId();
  edit((trip) => dayEdit.routeFromStops(trip, stopIds, id, newId), t('Create route from waypoints'));
}

/** Ends the route at the point and continues it as a new route right after it. */
export function splitRoute(routeId: string, pointId: string): void {
  const id = newId();
  edit((trip) => dayEdit.splitRoute(trip, routeId, pointId, id, newId), t('Split route'));
}

export function removeRoute(routeId: string): void {
  editDay((trip, dayId) => dayEdit.removeRoute(trip, dayId, routeId), t('Remove route'));
  if (activeRouteId() === routeId) setActiveRouteId(undefined);
}

/** Applies a route edit (see routeEdit) to a route; the day's bound stops follow their points. */
function changeRoute(routeId: string, change: (route: Route) => Route, label?: string): void {
  edit((trip) => dayEdit.updateRoute(trip, routeId, change), label);
}

/** Applies an edit of a routed route; a track stays as it is. */
function changeRoutedRoute(routeId: string, change: (route: RoutedRoute) => RoutedRoute, label?: string): void {
  changeRoute(routeId, dayEdit.routedOnly(change), label);
}

/** Leaves out the track's points that keep its line within `toleranceM`. */
export function condenseTrack(routeId: string, toleranceM: number): void {
  changeRoute(routeId, (r) => (r.kind === 'track' ? routeEdit.condenseTrack(r, toleranceM) : r), t('Reduce points'));
}

/** Makes a route of the track, right after it, with copies of the track's stops: its points thinned at `toleranceM`, the legs between them routed along the roads. The track stays. */
export function convertTrackToRoute(routeId: string, toleranceM: number): void {
  edit((trip) => dayEdit.addMadeOf(trip, routeId, (r) => (r.kind === 'track' ? routeEdit.trackToRoute(r, toleranceM, newId) : undefined), newId), t('Convert to route'));
}

/** Makes a track of the route, right after it, with copies of the route's stops beside it: its line as it runs now, kept as it is. The route stays. */
export function convertRouteToTrack(routeId: string): void {
  edit((trip) => dayEdit.addMadeOf(trip, routeId, (r) => (r.kind === 'routed' ? routeEdit.routeToTrack(r, newId()) : undefined), newId), t('Convert to track'));
}

/** Changes what a route says about itself; a new profile or motorway dial routes its legs again. */
export function updateRoute(routeId: string, settings: Partial<routeEdit.RouteSettings>): void {
  changeRoute(routeId, (r) => routeEdit.changeSettings(r, settings), t('Edit route'));
}

export function appendPoint(routeId: string, lngLat: LngLat): void {
  changeRoutedRoute(routeId, (r) => routeEdit.appendPoint(r, { id: newId(), lngLat: roundLngLat(lngLat) }), t('Add point'));
}

/** Inserts a point of a route before the one at `index`. */
export function insertPoint(routeId: string, index: number, lngLat: LngLat): void {
  changeRoutedRoute(routeId, (r) => routeEdit.insertPoint(r, index, { id: newId(), lngLat: roundLngLat(lngLat) }), t('Insert point'));
}

export function movePoint(routeId: string, pointId: string, lngLat: LngLat): void {
  changeRoutedRoute(routeId, (r) => routeEdit.movePoint(r, pointId, roundLngLat(lngLat)), t('Move point'));
}

export function removePoint(routeId: string, pointId: string): void {
  changeRoutedRoute(routeId, (r) => routeEdit.removePoint(r, pointId), t('Remove point'));
}

/** Makes the leg that leads to the point straight, or routed again. */
export function setStraight(routeId: string, pointId: string, straight: boolean): void {
  changeRoutedRoute(routeId, (r) => routeEdit.setStraight(r, pointId, straight), t(straight ? 'Straight leg' : 'Routed leg'));
}

/** Stores a routed leg; routing results are no undo steps. */
export function setRouteLeg(routeId: string, key: string, leg: RoutedLeg): void {
  changeRoutedRoute(routeId, (r) => routeEdit.addLeg(r, key, leg));
}

/** Drops a route's routed legs so that they are routed again; undoing it brings the old ones back. */
export function clearLegs(routeId: string): void {
  edit((trip) => dayEdit.clearLegs(trip, routeId), 'Reroute');
}

/** Makes a stop of a point of a route. */
export function convertPoint(routeId: string, pointId: string): void {
  edit((trip) => {
    const day = dayEdit.dayOfRoute(trip, routeId);
    return day ? dayEdit.convertPoint(trip, day.id, pointId, newId()) : trip;
  }, t('Add stop'));
}

/** Inserts a point of a route before the one at `index` and makes a stop of it, as one step. */
export function insertStop(routeId: string, index: number, lngLat: LngLat): void {
  editDay((trip, dayId) => dayEdit.insertStop(trip, dayId, routeId, index, roundLngLat(lngLat), newId(), newId()), t('Add stop'));
}

/** Adds a stop beside the route being edited. */
export function addStopBeside(lngLat: LngLat): void {
  const routeId = editingRouteId();
  if (routeId) editDay((trip, dayId) => dayEdit.addStop(trip, dayId, routeId, roundLngLat(lngLat), newId()), t('Add stop'));
}

/** Whether the map shows the stops of the route or track `routeId`: all while nothing is taken up, else those of what is taken up alone, as its line is drawn alone. */
export const showsStopsOf = (routeId: string | null): boolean => activeRouteId() === undefined || routeId === activeRouteId();

/** Of a day's stops those the map shows (see showsStopsOf), each place once where several routes have a copy of it. */
export const stopsOnMap = (stops: readonly Stop[]): Stop[] => dayEdit.distinctStops(stops.filter((stop) => showsStopsOf(stop.routeId)));

/** Where its route passes closest to a stop of the selected day that stands beside it; none for a stop on a point, or beside a route without a line. */
const nearOf = (stopId: string): SequenceEntry['near'] => selectedSequence().find((e) => e.stop?.id === stopId)?.near;

/** Whether a stop of the selected day that stands beside its route can be bound where the route passes closest: a track has no points to bind to. */
export function canConnect(stopId: string): boolean {
  const near = nearOf(stopId);
  return near !== undefined && routeById(near.routeId)?.kind === 'routed';
}

/** Binds a stop of the selected day that stands beside its route to the route where it passes closest. */
export function connectStop(stopId: string): void {
  const near = nearOf(stopId);
  if (near) editDay((trip, dayId) => dayEdit.connectStop(trip, dayId, stopId, near.legIndex + 1, newId()), t('Connect stop'));
}

export function disconnectStop(stopId: string): void {
  editDay((trip, dayId) => dayEdit.disconnectStop(trip, dayId, stopId), t('Disconnect stop'));
}

export function moveStop(stopId: string, lngLat: LngLat): void {
  editDay((trip, dayId) => dayEdit.moveStop(trip, dayId, stopId, roundLngLat(lngLat)), t('Move stop'));
}

export function removeStop(stopId: string): void {
  edit((trip) => dayEdit.removeParts(trip, 'stop', [stopId]), t('Remove stop'));
}

/** Changes what a stop says about itself. */
export function updateStop(stopId: string, change: Partial<Omit<Stop, 'id' | 'pointId'>>, label = t('Edit stop')): void {
  edit((trip) => withStopChanged(trip, stopId, change), label);
}

/** Gives stops a symbol, as one step to undo. */
export function setStopSymbols(stopIds: readonly string[], symbol: string): void {
  edit((trip) => stopIds.reduce((to, id) => withStopChanged(to, id, { symbol }), trip), t('Edit stop'));
}

export function addDay(): void {
  const id = newId();
  edit((trip) => dayEdit.addDay(trip, id), t('Add day'));
  selectDay(id);
}

/** Adds a section of the name to the open collection and shows it. */
export function addSection(name: string): void {
  const id = newId();
  edit((trip) => dayEdit.updateDay(dayEdit.addDay(trip, id), id, (day) => ({ ...day, name })), t('Add category'));
  selectDay(id);
}

/** Adds a place at a position to the section shown, for its dialog to name: the answer is its id. */
export function addPlace(lngLat: LngLat): string {
  const id = newId();
  editDay((trip, dayId) => dayEdit.updateStop(dayEdit.addStop(trip, dayId, null, roundLngLat(lngLat), id), dayId, id, { name: t('New place') }), t('Add place'));
  return id;
}

/** Moves the day to place `to` among the days. */
export function moveDay(dayId: string, to: number): void {
  edit((trip) => dayEdit.moveDay(trip, dayId, to), t('Move day'));
}

/** Moves the route to place `to` among the routes of its day. */
export function moveRoute(routeId: string, to: number): void {
  edit((trip) => dayEdit.moveRoute(trip, routeId, to), t('Move route'));
}

/** Adds copied routes, with their stops, at the end of a day, as one step to undo. */
export function pasteRoutes(dayId: string, copied: readonly dayEdit.CopiedRoute[]): void {
  edit((trip) => copied.reduce((t, c) => dayEdit.pasteRoute(t, dayId, c, newId), trip), t(copied.length > 1 ? 'Paste routes' : 'Paste route'));
}

/** Adds copied stops to a day, as one step to undo: to each of its routes and tracks its own copy, or as places to a category of a list of places. */
export function pasteStops(dayId: string, stops: readonly Stop[]): void {
  edit((trip) => dayEdit.pasteStops(trip, dayId, stops, newId), t(stops.length > 1 ? 'Paste stops' : 'Paste stop'));
}

/** Adds copied stops to a route or track as its own, each on its point where it stands on one, else beside it. */
export function pasteStopsIntoRoute(routeId: string, stops: readonly Stop[]): void {
  edit((trip) => dayEdit.pasteStopsIntoRoute(trip, routeId, stops, newId), t(stops.length > 1 ? 'Paste stops' : 'Paste stop'));
}

/** Adds copied days, with their routes and stops, after a day or at the trip's end; answers the ids of the days made, in the order of `days`. */
export function pasteDays(days: readonly Day[], afterId: string | undefined): string[] {
  const before = new Set(openTrip()?.days.map((day) => day.id));
  edit((trip) => dayEdit.pasteDays(trip, days, afterId, newId), t(days.length > 1 ? 'Paste days' : 'Paste day'));
  return (openTrip()?.days ?? []).filter((day) => !before.has(day.id)).map((day) => day.id);
}

/** Shows no day and takes up no route that an edit took away. */
function leaveWhatIsGone(): void {
  if (selectedDayId() && !selectedDay()) selectDay(undefined);
  else if (activeRouteId() && !activeRoute()) setActiveRouteId(undefined);
}

/** Removes days, routes or stops of the trip, as one step to undo. */
export function removeParts(kind: dayEdit.PartKind, ids: readonly string[]): void {
  edit((trip) => dayEdit.removeParts(trip, kind, ids), t('Remove'));
  leaveWhatIsGone();
}

/** Copies each of the days, routes or stops right after itself, as one step to undo. */
export function duplicateParts(kind: dayEdit.PartKind, ids: readonly string[]): void {
  edit((trip) => dayEdit.duplicateParts(trip, kind, ids, newId), t('Duplicate'));
}

/** Moves routes, with their stops, or stops, which the day's routes and tracks then take, to another day. */
export function movePartsToDay(kind: 'route' | 'stop', ids: readonly string[], dayId: string): void {
  edit((trip) => ids.reduce((next, id) => (kind === 'route' ? dayEdit.moveRouteToDay(next, id, dayId) : dayEdit.moveStopToDay(next, id, dayId, newId)), trip), t(kind === 'route' ? 'Move route' : 'Move stop'));
  leaveWhatIsGone();
}

/** Moves stops to a route or track, of their day or another, as its own. */
export function moveStopsIntoRoute(ids: readonly string[], routeId: string): void {
  edit((trip) => ids.reduce((next, id) => dayEdit.moveStopIntoRoute(next, id, routeId), trip), t('Move stop'));
}

/** Moves the stops of days into another day and removes the days, as one step to undo: categories of a list of places joined into one. */
export function mergeDaysInto(ids: readonly string[], dayId: string): void {
  edit((trip) => {
    const stops = trip.days.filter((day) => ids.includes(day.id)).flatMap((day) => day.stops);
    return dayEdit.removeParts(stops.reduce((next, stop) => dayEdit.moveStopToDay(next, stop.id, dayId, newId), trip), 'day', ids);
  }, t('Merge categories'));
  leaveWhatIsGone();
}

/** Moves days to right after another. */
export function moveDaysAfter(ids: readonly string[], afterId: string): void {
  edit((trip) => dayEdit.moveDaysAfter(trip, ids, afterId), t('Move day'));
}

/** Removes a day; the day before it, or the first, is selected instead. */
export function removeDay(dayId: string): void {
  const days = openTrip()?.days ?? [];
  const index = days.findIndex((d) => d.id === dayId);
  if (index < 0) return;
  edit((trip) => dayEdit.removeDay(trip, dayId), t('Remove day'));
  if (selectedDayId() === dayId) selectDay((days[index - 1] ?? days[index + 1])?.id);
}

/** Changes what a day says about itself: its name, date and notes. */
export function updateDay(dayId: string, change: Pick<Day, 'name' | 'date' | 'notes'>): void {
  edit((trip) => dayEdit.updateDay(trip, dayId, (day) => withChanges(day, change)), t('Edit day'));
}

/** Changes what the trip says about itself: its name, description, and whether it has been ridden. */
export function updateTrip(change: Pick<Trip, 'name' | 'description' | 'state'>): void {
  edit((trip) => withChanges(trip, change), t('Edit trip'));
}
