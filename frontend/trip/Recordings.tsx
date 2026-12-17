import { createSignal, For, Show } from 'solid-js';
import { t } from '../i18n/t';
import { errorMessage, type FoundRidingDay, type Recording } from '../api';
import { GPX_FILE_TYPES } from '../gpx/import';
import type { Day } from '../model/trip';
import { totalDistance } from '../recording/rides';
import { copyRecordings, heldRecordings, isCutRecording } from '../state/clipboard';
import { clearPartSelection, partSelect, partsOfMenu } from '../state/partSelection';
import { showWhole } from '../state/drawing';
import { isRecordingPinned, pinRecordings } from '../state/pins';
import { showRecording } from '../state/recordingView';
import { showInRides } from '../state/tabs';
import {
  activeRecordingId,
  addedText,
  addRecording,
  assignRidingDay,
  closeLookup,
  isPreviewed,
  loadedTrack,
  lookUp,
  lookupOf,
  preview,
  moveRecording,
  recordingAction,
  recordingColor,
  recordingNote,
  recordingsAmong,
  recordingsOf,
  takeOffDay,
  renameRecording,
  trackOf,
} from '../state/recordings';
import { openTrip, selectedDayId } from '../state/trip';
import { cardMenu } from '../ui/cardMenu';
import { counted, dateText, distanceText, momentText } from '../ui/format';
import { IconButton } from '../ui/IconButton';
import { CloseIcon, PlusIcon, SearchIcon } from '../ui/icons';
import { menuNote, type MenuItem } from '../ui/menu';
import { MenuButton } from '../ui/MenuButton';
import { NameDialog } from '../ui/NameDialog';
import { Pad } from '../ui/Pad';
import { foundBecause } from './labels';
import { Pin, pinItems } from '../ui/Pin';
import { moveToDayItem } from './partMenu';
import { pickFiles } from '../ui/pickFile';

/** Keeps GPX files of one track each as rides on the day, shows what was added whole on the map and says under the day's recordings how each went. */
export function addRecordingFiles(dayId: string, files: readonly File[]): Promise<void> {
  if (files.length === 0) return Promise.resolve();
  return recordingAction(dayId, async () => {
    const added: string[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        const recording = await addRecording(dayId, await file.text(), file.name.replace(/\.gpx$/i, ''));
        const track = loadedTrack(recording);
        if (track) showWhole(track.points);
        added.push(t('{file} added as “{name}”.', { file: file.name, name: recording.name }));
      } catch (fault) {
        failed.push(`${file.name}: ${errorMessage(fault)}`);
      }
    }
    if (failed.length > 0) throw new Error([...added, ...failed].join(' '));
    return added.join(' ');
  });
}

/** Asks for GPX files of one track each and keeps them as rides on the day, whatever they hold of times. */
export function addRecordingPicked(dayId: string): void {
  void pickFiles({ accept: GPX_FILE_TYPES }).then((files) => addRecordingFiles(dayId, files));
}

/** The rides on the opened day, a row each with its pin and its colour on the map: adding one, and on a trip's day looking up those that may be its. */
export function DayRecordings(props: { day: Day }) {
  const recordings = () => recordingsOf(props.day.id);
  const [renamed, setRenamed] = createSignal<Recording>();
  const rename = (recording: Recording, name: string) => void recordingAction(recording.dayId, () => renameRecording(recording, name));
  return (
    <>
      <div class="row">
        <h4 class="grow">{t('Recordings')}</h4>
        <Show when={openTrip()?.kind === 'trip'}>
          <IconButton label={t('Find recordings…')} onClick={() => void recordingAction(props.day.id, () => lookUp(props.day))}>
            <SearchIcon />
          </IconButton>
        </Show>
        <IconButton label={t('Add recording…')} onClick={() => addRecordingPicked(props.day.id)}>
          <PlusIcon />
        </IconButton>
      </div>
      <ul class="recordings">
        <For each={recordings()}>{(recording) => <RecordingItem recording={recording} onRename={setRenamed} />}</For>
      </ul>
      <Show when={recordingNote(props.day.id)}>{(note) => <p class="hint" classList={{ muted: !note().error, error: note().error }}>{note().text}</p>}</Show>
      <Show when={lookupOf(props.day.id)}>{(looked) => <FoundRecordings dayId={props.day.id} found={looked().found} />}</Show>
      <NameDialog
        title={t('Rename recording')}
        open={renamed() !== undefined}
        placeholder={t('Recording name')}
        initial={renamed()?.name}
        onClose={() => setRenamed(undefined)}
        onSubmit={(name) => rename(renamed()!, name)}
      />
    </>
  );
}

/**
 * What a day's lookup found among the user's rides: a row for each day of riding with
 * its date, its rides, how far it went and why it was found; a click shows it on the
 * map, the plus puts its rides on the day.
 */
function FoundRecordings(props: { dayId: string; found: FoundRidingDay[] | undefined }) {
  const said = () => {
    if (!props.found) return t('Searching your rides…');
    if (props.found.length === 0) return t('No other rides match this day\'s date or routes.');
    return t('Possible matches for this day: {what}', { what: counted(props.found.length, 'riding day') });
  };
  const detail = (ridingDay: FoundRidingDay) =>
    [
      ridingDay.rides.length > 1 ? counted(ridingDay.rides.length, 'recording') : ridingDay.date !== null && ridingDay.rides[0]!.name,
      distanceText(totalDistance(ridingDay.rides)),
      ...foundBecause(ridingDay),
    ]
      .filter(Boolean)
      .join(' · ');
  const assign = (ridingDay: FoundRidingDay) =>
    void recordingAction(props.dayId, async () => {
      await assignRidingDay(props.dayId, ridingDay);
      return addedText(ridingDay.rides);
    });
  return (
    <div>
      <div class="row">
        <p class="muted hint grow">{said()}</p>
        <IconButton label={t('Close')} onClick={closeLookup}>
          <CloseIcon />
        </IconButton>
      </div>
      <ul class="recordings">
        <For each={props.found}>
          {(ridingDay) => (
            <li class="recording" classList={{ opened: isPreviewed(ridingDay) }}>
              <div class="row">
                <button class="text grow" onClick={() => preview(ridingDay)}>
                  <span class="lines grow">
                    <span class="name">{ridingDay.date === null ? ridingDay.rides[0]!.name : dateText(ridingDay.date)}</span>
                    <span class="muted detail">{detail(ridingDay)}</span>
                  </span>
                </button>
                <IconButton label={t('Assign to this day')} onClick={() => assign(ridingDay)}>
                  <PlusIcon />
                </IconButton>
              </div>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

/** Copies rides on a day of the open trip, to be put on the day they are pasted onto; cut, they are taken off theirs then. */
export function clipRecordings(chosen: readonly Recording[], cut: boolean): void {
  if (chosen.length > 0) copyRecordings([...chosen], cut ? chosen[0]!.dayId : undefined);
}

/** Takes rides off their day of the open trip; they stay rides. */
export async function takeRecordingsOff(chosen: readonly Recording[]): Promise<void> {
  const [first] = chosen;
  if (!first) return;
  await recordingAction(first.dayId, async () => {
    for (const r of chosen) await takeOffDay(r.id, r.dayId);
    clearPartSelection();
  });
}

/**
 * The menu of a recording, or of the selected recordings it is one of: rename, cut, copy,
 * move to another day, show it among the rides, for several their pins, take off
 * the day. What takes one recording alone is left out for several.
 */
function recordingMenu(recording: Recording, onRename: (recording: Recording) => void): MenuItem[] {
  const dayId = recording.dayId;
  const chosen = recordingsAmong(dayId, partsOfMenu('recording', String(recording.id)));
  const several = chosen.length > 1;
  const move = (to: string) =>
    void recordingAction(dayId, async () => {
      for (const r of chosen) await moveRecording(r, to);
      clearPartSelection();
    });
  return [
    ...(several ? [menuNote(t('{what} selected', { what: counted(chosen.length, 'recording') }))] : []),
    ...(several ? [] : [{ label: t('Rename…'), run: () => onRename(recording) }]),
    { label: t('Cut'), run: () => clipRecordings(chosen, true) },
    { label: t('Copy'), run: () => clipRecordings(chosen, false) },
    ...moveToDayItem(dayId, move),
    ...(several ? [] : [{ label: t('Show in Recordings'), run: () => showInRides(recording) }]),
    ...(several ? pinItems((pinned) => pinRecordings(chosen.map((r) => r.id), pinned)) : []),
    { label: t('Remove from this day'), run: () => void takeRecordingsOff(chosen) },
  ];
}

/**
 * A recording as a row: its colour, its name over when it began and its length, or over
 * why its file cannot be read, and its pin; a click opens it, which shows it whole on the
 * map with its figures, and a click on the opened one closes it;
 * with Cmd, Ctrl or Shift it selects, as a tap on its pad does; its menu is recordingMenu.
 */
function RecordingItem(props: { recording: Recording; onRename: (recording: Recording) => void }) {
  const track = () => trackOf(props.recording);
  const detail = () => {
    const loaded = track();
    if (loaded instanceof Error) return loaded.message;
    const { startedAt, distanceM } = props.recording;
    return `${startedAt ? momentText(startedAt) : t('no times')} · ${distanceText(distanceM)}`;
  };
  const isOpened = () => activeRecordingId() === props.recording.id && selectedDayId() === props.recording.dayId;
  const select = partSelect('recording', String(props.recording.id), () => recordingsOf(props.recording.dayId).map((r) => String(r.id)));
  return (
    <li
      class="recording"
      classList={{ opened: isOpened(), selected: select.selected(), cut: isCutRecording(props.recording) }}
      ref={(el) => cardMenu(el, () => recordingMenu(props.recording, props.onRename))}
    >
      <div class="row">
        <Pad
          label={t('Select {name}, or drag it', { name: props.recording.name })}
          selected={select.selected()}
          onToggle={select.onToggle}
          carries={() => {
            const chosen = recordingsAmong(props.recording.dayId, partsOfMenu('recording', String(props.recording.id)));
            return heldRecordings(chosen.length === 1 ? props.recording.name : counted(chosen.length, 'recording'), chosen, props.recording.dayId);
          }}
        />
        <button class="text grow" aria-pressed={isOpened()} onClick={(e) => select.onClick(e) || showRecording(props.recording)}>
          <span class="swatch" style={{ background: recordingColor(props.recording) }} />
          <span class="lines grow">
            <span class="name">{props.recording.name}</span>
            <span class="muted detail">{detail()}</span>
          </span>
        </button>
        <Pin of={props.recording.name} pinned={isRecordingPinned(props.recording.id)} onToggle={(pinned) => pinRecordings([props.recording.id], pinned)} />
        <MenuButton of={props.recording.name} items={() => recordingMenu(props.recording, props.onRename)} />
      </div>
    </li>
  );
}
