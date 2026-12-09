import { useMemo, useState } from 'react';
import { Alert, Linking, Modal } from 'react-native';
import { Image } from 'expo-image';
import { CalendarPicker } from '@/components/CalendarPicker';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from '@/components/ThemedGradient';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { EventsMap, MAP_SUPPORTED, type MapArea } from '@/components/EventsMap';
import { BOROUGHS, inPlace, myPosition, NEAR_MILES, NYC_VIEW, zoomForMiles, type LatLng, type Place } from '@/lib/event-places';
import { useAuth } from '@/lib/auth-context';
import { useTeam } from '@/lib/team';
import { dayHeading, metaFor, timeLabel, WINDOW_DAYS, ymd, type EventOccurrence } from '@/lib/events';
import { useEvents } from '@/lib/use-events';
import { fonts, radius, shadow, makeStyles, useColors } from '@/lib/theme';

type When = 'going' | 'today' | 'tomorrow' | 'week' | 'dates' | 'all';
type Kind = 'all' | 'mine' | 'featured' | 'open-mic' | 'jam' | 'collab' | 'other';

// Left to right: All dates, Today, This week, then Pick dates (added after these).
const WHEN: { value: When; label: string }[] = [
  { value: 'all', label: 'All dates' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
];

// Shown in the Categories dropdown.
const KINDS: { value: Kind; label: string }[] = [
  { value: 'open-mic', label: 'Open mics' },
  { value: 'jam', label: 'Jams' },
  { value: 'collab', label: 'Collab events' },
  { value: 'other', label: 'Shows & meetups' },
];

type Range = { start: Date; end: Date | null };
const rangeLabel = (r: Range) => {
  const f = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return r.end && r.end.getTime() !== r.start.getTime() ? `${f(r.start)} – ${f(r.end)}` : f(r.start);
};
function inRange(e: EventOccurrence, r: Range) {
  const from = new Date(r.start).setHours(0, 0, 0, 0);
  const to = new Date(r.end ?? r.start).setHours(23, 59, 59, 999);
  return e.start >= from && e.start <= to;
}

function inWhen(e: EventOccurrence, when: When) {
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  if (when === 'today') return e.date === ymd(today);
  if (when === 'tomorrow') return e.date === ymd(tomorrow);
  if (when === 'week') return e.start < new Date(today).setHours(0, 0, 0, 0) + 7 * 86400000;
  return true;
}

function inKind(e: EventOccurrence, kind: Kind, me?: string) {
  if (kind === 'all') return true;
  // Events you posted, including ones still in review.
  if (kind === 'mine') return !!me && e.host?.id === me;
  if (kind === 'featured') return e.collabHosted || !!e.featured;
  if (kind === 'collab') return e.collabHosted;
  if (kind === 'other') return !e.collabHosted && (e.type === 'show' || e.type === 'meetup');
  return !e.collabHosted && e.type === kind;
}

export default function Events() {
  const styles = useStyles();
  const colors = useColors();
  const { events, going, error, refresh, isGoing } = useEvents();
  const team = useTeam();
  const { user } = useAuth();
  const [when, setWhen] = useState<When>('all');
  const [catOpen, setCatOpen] = useState(false);
  const [catX, setCatX] = useState(0);
  const [kindScroll, setKindScroll] = useState(0);
  const [kind, setKind] = useState<Kind>('all');
  const [range, setRange] = useState<Range | null>(null);
  const [draft, setDraft] = useState<Range | null>(null);
  const [calOpen, setCalOpen] = useState(false);
  const [minDay, maxDay] = useMemo(() => {
    const a = new Date();
    a.setHours(0, 0, 0, 0);
    const b = new Date(a);
    b.setDate(a.getDate() + WINDOW_DAYS - 1);
    return [a, b];
  }, []);
  const [selected, setSelected] = useState<EventOccurrence | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { height, width } = useWindowDimensions();

  const mine = useMemo(() => (events ?? []).filter(isGoing), [events, isGoing]);
  // What the filters pick (all pins on the map)...
  const picked = useMemo(
    () =>
      (when === 'going'
        ? mine
        : when === 'dates' && range
          ? (events ?? []).filter((e) => inRange(e, range))
          : (events ?? []).filter((e) => inWhen(e, when))
      ).filter((e) => inKind(e, kind, user?.uid)),
    [events, mine, when, kind, range, user?.uid],
  );
  // ...and then only one part of the city: near you, one borough, or the map area you searched.
  const [mapArea, setMapArea] = useState<MapArea | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number; zoom: number; n: number } | null>(null);
  const [me, setMe] = useState<LatLng | null>(null);
  const [nearOpen, setNearOpen] = useState(false);
  const moved = !!mapArea && !(place?.type === 'rect' && place.area === mapArea);
  const shown = useMemo(() => picked.filter((e) => inPlace(e, place)), [picked, place]);
  // Near me and boroughs also thin out the pins; a searched map area keeps every pin so you can keep exploring.
  const pins = place && place.type !== 'rect' ? shown : picked;

  const moveMap = (c: LatLng, zoom: number) => {
    setMapArea(null);
    setFocus((f) => ({ lat: c.lat, lng: c.lng, zoom, n: (f?.n ?? 0) + 1 }));
  };
  const clearPlace = () => {
    setPlace(null);
    setSelected(null);
    moveMap(NYC_VIEW.center, NYC_VIEW.zoom);
  };
  async function locate(): Promise<LatLng | null> {
    const p = await myPosition();
    if (!p) {
      Alert.alert('Location is off', 'Turn on location for Collab in Settings to see events near you.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
      return null;
    }
    setMe(p);
    return p;
  }
  async function goToMe() {
    const p = await locate();
    if (p) moveMap(p, 13.5);
  }
  async function pickNear(miles: number | null) {
    setNearOpen(false);
    setSelected(null);
    if (miles === null) return clearPlace();
    const p = me ?? (await locate());
    if (!p) return;
    setPlace({ type: 'near', miles, center: p });
    moveMap(p, zoomForMiles(miles, p.lat));
  }
  function pickBorough(b: (typeof BOROUGHS)[number]) {
    setSelected(null);
    if (place?.type === 'borough' && place.borough === b.borough) return clearPlace();
    setPlace({ type: 'borough', borough: b.borough });
    moveMap(b.center, b.zoom);
  }
  const placeLabel =
    place?.type === 'near' ? `within ${place.miles} mi of you` : place?.type === 'borough' ? `in ${place.borough}` : 'in this map area';

  // Group the list by day ("Today", "Tomorrow", "Friday, Nov 20").
  const days = useMemo(() => {
    const out: { title: string; items: EventOccurrence[] }[] = [];
    for (const e of shown) {
      const title = dayHeading(e.start);
      const last = out[out.length - 1];
      if (last?.title === title) last.items.push(e);
      else out.push({ title, items: [e] });
    }
    return out;
  }, [shown]);

  async function pullToRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  const open = (e: EventOccurrence) => router.push({ pathname: '/event/[key]', params: { key: e.key } });

  const catLabel = KINDS.find((k) => k.value === kind)?.label;
  const pickKind = (k: Kind) => {
    setKind(k);
    setCatOpen(false);
    setSelected(null);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <LinearGradient colors={['#E6F1F7', '#F3E9D8']} style={StyleSheet.absoluteFill} />
      {/* The whole page scrolls: title, filters, map and the list. */}
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={colors.blue} />}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1}>
              Events
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              Open mics, jams & Collab nights
            </Text>
          </View>
          {team.admin ? (
            <Pressable
              onPress={() => router.push('/event/review')}
              style={[styles.review, team.pending > 0 && styles.reviewOn]}
              accessibilityRole="button"
              accessibilityLabel={`Review events, ${team.pending} waiting`}
            >
              <Ionicons name="shield-checkmark" size={16} color={team.pending > 0 ? '#17151F' : colors.textSecondary} />
              {team.pending > 0 ? <Text style={styles.reviewText}>{team.pending}</Text> : null}
            </Pressable>
          ) : null}
          <Pressable onPress={() => router.push('/event/new')} style={styles.post} accessibilityRole="button" accessibilityLabel="Create an event">
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={styles.postText} numberOfLines={1}>
              Create
            </Text>
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll} contentContainerStyle={styles.segRow}>
          {WHEN.map((w) => (
            <Pill key={w.value} label={w.label} on={when === w.value} onPress={() => (setWhen(w.value), setSelected(null))} strong />
          ))}
          <Pill
            label={when === 'dates' && range ? rangeLabel(range) : 'Pick dates'}
            on={when === 'dates'}
            onPress={() => {
              setDraft(range);
              setCalOpen(true);
            }}
            strong
          />
        </ScrollView>

        {/* All · Featured · Categories ▾ (the dropdown floats over the map). */}
        <View style={styles.kindWrap}>
          {/* Scrolls sideways on narrow phones or when a long category is picked. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.kindScroll}
            contentContainerStyle={styles.kindRow}
            scrollEventThrottle={16}
            onScroll={(ev) => setKindScroll(ev.nativeEvent.contentOffset.x)}
            onScrollBeginDrag={() => setCatOpen(false)}
          >
            <Pill label="All" on={kind === 'all'} onPress={() => pickKind('all')} />
            <Pill label="My events" on={kind === 'mine'} onPress={() => pickKind('mine')} />
            <Pill label="Featured" star on={kind === 'featured'} onPress={() => pickKind('featured')} />
            <View onLayout={(ev) => setCatX(ev.nativeEvent.layout.x)}>
              <Pill
                label={catLabel ?? 'Categories'}
                on={!!catLabel || catOpen}
                chevron={catOpen ? 'up' : 'down'}
                onPress={() => setCatOpen((o) => !o)}
              />
            </View>
          </ScrollView>
          {catOpen ? (
            <View style={[styles.dropdown, { left: Math.max(20, Math.min(catX - kindScroll, width - 20 - 210)) }]}>
              {KINDS.map((k, i) => {
                const dot =
                  k.value === 'collab'
                    ? metaFor({ type: 'meetup', collabHosted: true }).color
                    : k.value === 'open-mic' || k.value === 'jam'
                      ? metaFor({ type: k.value, collabHosted: false }).color
                      : metaFor({ type: 'show', collabHosted: false }).color;
                return (
                  <Pressable
                    key={k.value}
                    onPress={() => pickKind(k.value)}
                    style={({ pressed }) => [styles.dropItem, i > 0 && styles.dropDivider, pressed && { opacity: 0.7 }]}
                    accessibilityRole="button"
                  >
                    <View style={[styles.dot, { backgroundColor: dot }]} />
                    <Text style={[styles.dropText, kind === k.value && styles.dropTextOn]}>{k.label}</Text>
                    {kind === k.value ? <Ionicons name="checkmark" size={18} color={colors.blue} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        <Modal visible={calOpen} transparent animationType="slide" onRequestClose={() => setCalOpen(false)}>
          <Pressable style={styles.calBackdrop} onPress={() => setCalOpen(false)} accessibilityLabel="Close" />
          <View style={styles.calSheet}>
            <Text style={styles.calTitle}>Pick dates</Text>
            <Text style={styles.calSub}>Tap a day, or tap two days for a range.</Text>
            <CalendarPicker
              mode="range"
              min={minDay}
              max={maxDay}
              start={draft?.start ?? null}
              end={draft?.end ?? null}
              onChange={(start, end) => setDraft({ start, end })}
            />
            <Pressable
              disabled={!draft}
              onPress={() => {
                if (!draft) return;
                setRange(draft);
                setWhen('dates');
                setSelected(null);
                setCalOpen(false);
              }}
              style={[styles.calApply, !draft && { opacity: 0.4 }]}
              accessibilityRole="button"
            >
              <Text style={styles.calApplyText}>{draft ? `Show ${rangeLabel(draft)}` : 'Pick a day'}</Text>
            </Pressable>
          </View>
        </Modal>

        <Modal visible={nearOpen} transparent animationType="fade" onRequestClose={() => setNearOpen(false)}>
          <Pressable style={styles.nearBackdrop} onPress={() => setNearOpen(false)} accessibilityLabel="Close">
            <Pressable style={styles.nearSheet} onPress={() => {}}>
              <Text style={styles.nearTitle}>Show events within</Text>
              {[...NEAR_MILES, null].map((m) => {
                const on = m === null ? place?.type !== 'near' : place?.type === 'near' && place.miles === m;
                return (
                  <Pressable
                    key={String(m)}
                    onPress={() => pickNear(m)}
                    style={({ pressed }) => [styles.nearRow, pressed && { opacity: 0.7 }]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <Text style={[styles.nearText, on && styles.nearTextOn]}>{m === null ? 'Anywhere in NYC' : `${m} ${m === 1 ? 'mile' : 'miles'} of me`}</Text>
                    {on ? <Ionicons name="checkmark" size={20} color={colors.blue} /> : null}
                  </Pressable>
                );
              })}
            </Pressable>
          </Pressable>
        </Modal>

        {MAP_SUPPORTED ? (
          <View style={[styles.mapCard, { height: Math.round(height * 0.32) }]}>
            <EventsMap
              events={pins}
              selectedKey={selected?.key}
              onSelect={setSelected}
              onAreaChange={setMapArea}
              focus={focus}
              showMe={!!me}
              style={StyleSheet.absoluteFill}
            />
            <Pressable
              onPress={goToMe}
              style={({ pressed }) => [styles.locate, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel="Show my location"
              hitSlop={6}
            >
              <Ionicons name="locate" size={20} color="#2A3B4D" />
            </Pressable>
            {!selected ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.placeRow} contentContainerStyle={styles.placeRowIn}>
                <Pressable
                  onPress={() => setNearOpen(true)}
                  style={({ pressed }) => [styles.placeChip, place?.type === 'near' && styles.placeChipOn, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="navigate" size={13} color={place?.type === 'near' ? colors.white : '#2A3B4D'} />
                  <Text style={[styles.placeText, place?.type === 'near' && styles.placeTextOn]}>
                    {place?.type === 'near' ? `Within ${place.miles} mi` : 'Near me'}
                  </Text>
                  <Ionicons name="chevron-down" size={12} color={place?.type === 'near' ? colors.white : '#2A3B4D'} />
                </Pressable>
                {BOROUGHS.map((b) => {
                  const on = place?.type === 'borough' && place.borough === b.borough;
                  return (
                    <Pressable
                      key={b.borough}
                      onPress={() => pickBorough(b)}
                      style={({ pressed }) => [styles.placeChip, on && styles.placeChipOn, pressed && { opacity: 0.85 }]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                    >
                      <Text style={[styles.placeText, on && styles.placeTextOn]}>{b.borough}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {moved && !selected ? (
              <Pressable
                onPress={() => {
                  if (mapArea) setPlace({ type: 'rect', area: mapArea });
                  setSelected(null);
                }}
                style={({ pressed }) => [styles.searchArea, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
              >
                <Ionicons name="refresh" size={15} color={colors.white} />
                <Text style={styles.searchAreaText}>Search this area</Text>
              </Pressable>
            ) : null}
            {selected ? <SelectedCard e={selected} goingCount={(going.get(selected.key) ?? []).length} onPress={() => open(selected)} onClose={() => setSelected(null)} /> : null}
          </View>
        ) : null}

        {events === null ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.blue} />
          </View>
        ) : (
          <View style={styles.list}>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {when === 'going' ? (
              <View style={styles.areaBar}>
                <Text style={styles.areaText}>Your plans</Text>
                <Pressable
                  onPress={() => (setWhen('all'), setSelected(null))}
                  hitSlop={8}
                  style={styles.areaClear}
                  accessibilityRole="button"
                  accessibilityLabel="Show all events"
                >
                  <Text style={styles.areaClearText}>Show all</Text>
                </Pressable>
              </View>
            ) : mine.length ? (
              <Pressable
                onPress={() => (setWhen('going'), setSelected(null))}
                style={({ pressed }) => [styles.areaBar, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
              >
                <Text style={styles.areaText}>
                  You’re going to {mine.length} {mine.length === 1 ? 'event' : 'events'}
                </Text>
                <Text style={styles.areaClearText}>See plans ›</Text>
              </Pressable>
            ) : null}
            {place ? (
              <View style={styles.areaBar}>
                <Ionicons name="map-outline" size={15} color={colors.textSecondary} />
                <Text style={styles.areaText}>
                  {shown.length} {shown.length === 1 ? 'event' : 'events'} {placeLabel}
                </Text>
                <Pressable
                  onPress={clearPlace}
                  hitSlop={8}
                  style={styles.areaClear}
                  accessibilityRole="button"
                  accessibilityLabel="Show events everywhere"
                >
                  <Text style={styles.areaClearText}>Show all</Text>
                </Pressable>
              </View>
            ) : null}
            {days.length === 0 ? (
              <View style={styles.empty}>
                {when === 'going' ? (
                  <>
                    <Text style={styles.emptyTitle}>No plans yet</Text>
                    <Text style={styles.emptyBody}>Open any event and tap “I’m going”. Everything you’re going to shows up here.</Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.emptyEmoji}>🎤</Text>
                    <Text style={styles.emptyTitle}>
                      {kind === 'mine'
                        ? when === 'all' ? 'You haven’t posted any events yet' : 'None of your events fall on these dates'
                        : kind === 'featured' ? 'No featured events right now' : `Nothing listed ${when === 'today' ? 'tonight' : 'yet'}`}
                    </Text>
                    <Text style={styles.emptyBody}>
                      {kind === 'mine'
                        ? 'Tap Create to post one. Events you make show up here, even while they’re in review.'
                        : `${when === 'today' ? 'Try “This week”, or ' : ''}post one: a jam at your studio, a listening session, a showcase.`}
                    </Text>
                  </>
                )}
              </View>
            ) : (
              days.map((d) => (
                <View key={d.title} style={styles.day}>
                  <Text style={styles.dayTitle}>{d.title}</Text>
                  {d.items.map((e) => (
                    <EventRow key={e.key} e={e} goingCount={(going.get(e.key) ?? []).length} mine={isGoing(e)} onPress={() => open(e)} />
                  ))}
                </View>
              ))
            )}
            <Text style={styles.footnote}>Listings change. Check with the venue before you head out.</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Pill({
  label,
  on,
  onPress,
  strong,
  dot,
  star,
  chevron,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  strong?: boolean;
  dot?: string;
  star?: boolean;
  chevron?: 'up' | 'down';
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.pill, strong ? styles.pillStrong : null, on && (strong ? styles.pillStrongOn : styles.pillOn)]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      {star ? <Ionicons name={on ? 'star' : 'star-outline'} size={13} color={on ? colors.blue : colors.textSecondary} /> : null}
      <Text style={[styles.pillText, on && (strong ? styles.pillStrongTextOn : styles.pillTextOn)]}>{label}</Text>
      {chevron ? <Ionicons name={chevron === 'up' ? 'chevron-up' : 'chevron-down'} size={14} color={on ? colors.blue : colors.textSecondary} /> : null}
    </Pressable>
  );
}

function Badges({ e }: { e: EventOccurrence }) {
  const styles = useStyles();
  if (e.status === 'pending') return <Text style={[styles.badge, styles.badgePending]}>Pending review</Text>;
  if (e.featured && !e.collabHosted) return <Text style={[styles.badge, styles.badgeFeatured]}>★ Featured</Text>;
  return null;
}

function EventRow({ e, goingCount, mine, onPress }: { e: EventOccurrence; goingCount: number; mine?: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const meta = metaFor(e);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <View style={[styles.rowStripe, { backgroundColor: meta.color }]} />
      <View style={styles.rowTime}>
        <Text style={styles.rowTimeText}>{timeLabel(e.start).replace(/\s/, '\n')}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={[styles.rowType, { color: meta.color }]}>{meta.label.toUpperCase()}</Text>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {e.title}
        </Text>
        <Text style={styles.rowVenue} numberOfLines={1}>
          {e.venue} · {e.neighborhood}
        </Text>
        <View style={styles.rowMeta}>
          <Badges e={e} />
          {mine ? <Text style={styles.youGoing}>✓ You’re going</Text> : null}
          {e.capacity ? (
            goingCount >= e.capacity ? (
              <Text style={[styles.badge, styles.badgeFull]}>Full · waitlist open</Text>
            ) : (
              <Text style={[styles.badge, styles.badgeSpots]}>
                {e.capacity - goingCount} of {e.capacity} spots left
              </Text>
            )
          ) : null}
          {!e.capacity && goingCount > (mine ? 1 : 0) ? (
            <Text style={styles.going}>
              <Ionicons name="people" size={12} color={colors.blue} /> {mine ? `${goingCount - 1} others` : `${goingCount}`} going
            </Text>
          ) : null}
        </View>
      </View>
      {e.flyerURL ? (
        <Image source={{ uri: e.flyerURL }} style={styles.rowFlyer} contentFit="cover" transition={150} accessibilityLabel="Event flyer" />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      )}
    </Pressable>
  );
}

function SelectedCard({ e, goingCount, onPress, onClose }: { e: EventOccurrence; goingCount: number; onPress: () => void; onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const meta = metaFor(e);
  return (
    <Pressable onPress={onPress} style={styles.selCard} accessibilityRole="button">
      <View style={[styles.selIcon, { backgroundColor: meta.color }]}>
        <Ionicons name={e.type === 'jam' ? 'musical-notes' : 'mic'} size={18} color={colors.white} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.selTitle} numberOfLines={1}>
          {e.title}
        </Text>
        <Text style={styles.selSub} numberOfLines={1}>
          {dayHeading(e.start)} · {timeLabel(e.start)} · {e.venue}
          {goingCount ? ` · ${goingCount} going` : ''}
        </Text>
      </View>
      <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </Pressable>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  safe: { flex: 1 },
  flex: { flex: 1 },
  page: { paddingBottom: 32 },
  // One row: title + subtitle on the left, buttons on the right. Nothing wraps or stacks.
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14, gap: 8 },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.heading, fontSize: 30, color: colors.text },
  subtitle: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary, marginTop: 1 },
  calBackdrop: { flex: 1, backgroundColor: 'rgba(15,18,24,0.35)' },
  calSheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    paddingBottom: 34,
    gap: 10,
  },
  calTitle: { fontFamily: fonts.heading, fontSize: 20, color: colors.text, paddingHorizontal: 4 },
  calSub: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary, paddingHorizontal: 4, marginTop: -6 },
  calApply: { height: 50, borderRadius: 16, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  calApplyText: { fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.white },
  post: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.blue, paddingHorizontal: 14, height: 40, borderRadius: radius.full, flexShrink: 0 },
  postText: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.white },
  hScroll: { flexGrow: 0, flexShrink: 0 },
  segRow: { paddingHorizontal: 20, gap: 8, paddingBottom: 8 },
  kindWrap: { zIndex: 10, paddingBottom: 12 },
  kindScroll: { flexGrow: 0 },
  kindRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  dropdown: {
    position: 'absolute',
    top: 42,
    width: 210,
    backgroundColor: colors.white,
    borderRadius: 14,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  dropItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  dropDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  dropText: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.text },
  dropTextOn: { fontFamily: fonts.bodySemibold, color: colors.blue },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillOn: { borderColor: colors.blue, backgroundColor: '#EAF4F9' },
  pillStrong: { paddingHorizontal: 14, paddingVertical: 8 },
  pillStrongOn: { backgroundColor: colors.text, borderColor: colors.text },
  pillText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },
  pillTextOn: { color: colors.blue },
  pillStrongTextOn: { color: colors.white },
  dot: { width: 8, height: 8, borderRadius: 4 },
  mapCard: { marginHorizontal: 16, borderRadius: 20, overflow: 'hidden', backgroundColor: '#E9EDF0', ...shadow },
  selCard: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.white,
    ...shadow,
  },
  selIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  selTitle: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.text },
  selSub: { fontFamily: fonts.body, fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  center: { paddingVertical: 40, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingTop: 14 },
  error: { fontFamily: fonts.body, fontSize: 13, color: colors.red, marginBottom: 10, textAlign: 'center' },
  day: { marginBottom: 14 },
  dayTitle: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.textSecondary, letterSpacing: 0.4, marginBottom: 8, marginLeft: 4, textTransform: 'uppercase' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 16,
    paddingVertical: 12,
    paddingRight: 12,
    marginBottom: 8,
    overflow: 'hidden',
    ...shadow,
  },
  rowFlyer: { width: 54, height: 68, borderRadius: 10, backgroundColor: colors.bgSecondary },
  rowStripe: { width: 4, alignSelf: 'stretch' },
  rowTime: { width: 48, alignItems: 'center' },
  rowTimeText: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.text, textAlign: 'center', lineHeight: 17 },
  rowType: { fontFamily: fonts.bodySemibold, fontSize: 10, letterSpacing: 0.8 },
  rowTitle: { fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.text, marginTop: 1 },
  rowVenue: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary, marginTop: 1 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5, flexWrap: 'wrap' },
  badge: { fontFamily: fonts.bodySemibold, fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full, overflow: 'hidden' },
  badgePending: { backgroundColor: '#F1F1F1', color: colors.textSecondary },
  badgeFeatured: { backgroundColor: '#FFF3D6', color: '#9A6B00' },
  badgeSpots: { backgroundColor: '#E6F1F7', color: '#2F7FA6' },
  badgeFull: { backgroundColor: '#FBE3E1', color: '#B3412F' },
  going: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.blue },
  review: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    flexShrink: 0,
    backgroundColor: colors.white,
  },
  reviewOn: { backgroundColor: '#F2C14E' },
  reviewText: { fontFamily: fonts.bodySemibold, fontSize: 14, color: '#17151F' },
  searchArea: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgb(42,59,77)',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  locate: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgb(255,255,255)',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  placeRow: { position: 'absolute', left: 0, right: 0, bottom: 10, flexGrow: 0 },
  placeRowIn: { paddingHorizontal: 10, gap: 6 },
  placeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: 'rgb(255,255,255)',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  placeChipOn: { backgroundColor: 'rgb(42,59,77)' },
  placeText: { fontFamily: fonts.bodySemibold, fontSize: 13, color: 'rgb(42,59,77)' },
  placeTextOn: { color: 'rgb(255,255,255)' },
  nearBackdrop: { flex: 1, backgroundColor: 'rgba(10,12,16,0.5)', justifyContent: 'flex-end' },
  nearSheet: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  nearTitle: { fontFamily: fonts.heading, fontSize: 20, color: colors.text, marginBottom: 6 },
  nearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 },
  nearText: { fontFamily: fonts.bodyMedium, fontSize: 17, color: colors.text },
  nearTextOn: { fontFamily: fonts.bodySemibold, color: colors.blue },
  searchAreaText: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.white },
  areaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: colors.white,
  },
  areaText: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.text },
  areaClear: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: '#E6F1F7' },
  areaClearText: { fontFamily: fonts.bodySemibold, fontSize: 13, color: '#2F7FA6' },
  youGoing: { fontFamily: fonts.bodySemibold, fontSize: 12, color: '#2E8B57' },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 6 },
  emptyEmoji: { fontSize: 36 },
  emptyTitle: { fontFamily: fonts.heading, fontSize: 18, color: colors.text, textAlign: 'center' },
  emptyBody: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  footnote: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 8 },
}));
