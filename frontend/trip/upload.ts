import { createSignal } from 'solid-js';
import { errorMessage } from '../api';
import type { GpxContent } from '../gpx/gpx';
import { gpxToDayParts, isRecordedRide, readRouteFile, ROUTE_FILE, ROUTE_FILE_TYPES } from '../gpx/import';
import { t } from '../i18n/t';
import { newId } from '../model/trip';
import { defaultProfile, takesStops } from '../routing/dayEdit';
import { addFiles, mediaAction } from '../state/media';
import { addParts, openTrip } from '../state/trip';
import { counted } from '../ui/format';
import { pickFiles } from '../ui/pickFile';
import { addRecordingFiles } from './Recordings';

/** A file of routes with what was read from it. */
interface ReadFile {
  file: File;
  gpx: GpxContent;
}

const [note, setNote] = createSignal<{ dayId: string; text: string; errors: string[] }>();

/** How the last files added to the day's planning went: what each gave, and which could not be read or added. */
export const importNote = (dayId: string) => (note()?.dayId === dayId ? note() : undefined);

/** Reads files of routes; one that cannot be read is named in `errors` with the reason. */
async function readRouteFiles(files: readonly File[], errors: string[]): Promise<ReadFile[]> {
  const read: ReadFile[] = [];
  for (const file of files) {
    try {
      read.push({ file, gpx: await readRouteFile(file) });
    } catch (fault) {
      errors.push(`${file.name}: ${errorMessage(fault)}`);
    }
  }
  return read;
}

/** Adds the routes and stops of the files read to the day's planning and says what each gave, with `errors`. */
function addToPlanning(dayId: string, read: readonly ReadFile[], errors: string[]): void {
  const texts: string[] = [];
  for (const { file, gpx } of read) {
    const trip = openTrip();
    const day = trip?.days.find((d) => d.id === dayId);
    if (!trip || !day) return;
    const parts = gpxToDayParts(gpx, { fileName: file.name.replace(ROUTE_FILE, ''), profile: defaultProfile(day), newId });
    if (parts.routes.length === 0 && parts.stops.length > 0 && !takesStops(trip, day)) {
      errors.push(t('{file}: no route or track to add the waypoints to.', { file: file.name }));
      continue;
    }
    addParts(dayId, parts);
    const stops = (openTrip()?.days.find((d) => d.id === dayId)?.stops.length ?? 0) - day.stops.length;
    texts.push(t('{file}: {routes}, {stops} added.', { file: file.name, routes: counted(parts.routes.length, 'route'), stops: counted(stops, 'stop') }));
  }
  if (texts.length + errors.length > 0) setNote({ dayId, text: texts.join(' '), errors });
}

/** Asks for GPX and KML files and adds their routes and stops to the day's planning, whatever they hold. */
export async function importPicked(dayId: string): Promise<void> {
  const errors: string[] = [];
  addToPlanning(dayId, await readRouteFiles(await pickFiles({ accept: ROUTE_FILE_TYPES }), errors), errors);
}

/**
 * Asks for files and adds each to the day where it belongs: a recorded ride (see
 * isRecordedRide) to its recordings, any other file of routes to its planning, and the
 * rest to its additional media.
 */
export async function uploadPicked(dayId: string): Promise<void> {
  const files = await pickFiles({});
  const errors: string[] = [];
  const read = await readRouteFiles(files.filter((file) => ROUTE_FILE.test(file.name)), errors);
  const isRide = (one: ReadFile) => isRecordedRide(one.file.name, one.gpx);
  addToPlanning(dayId, read.filter((one) => !isRide(one)), errors);
  await addRecordingFiles(dayId, read.filter(isRide).map((one) => one.file));
  const media = files.filter((file) => !ROUTE_FILE.test(file.name));
  if (media.length > 0) await mediaAction(dayId, () => addFiles(dayId, media));
}
