import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';

interface LocationPickerMapProps {
  lat: number;
  lng: number;
  onChange: (coords: { lat: number; lng: number; address?: string }) => void;
}

const DEFAULT_CENTER = { lat: 23.8103, lng: 90.4125 };

function isQuotaError(err: unknown): boolean {
  const msg = String((err as { message?: string; status?: string; code?: number })?.message ?? err);
  const status = String((err as { status?: string })?.status ?? '');
  const code = (err as { code?: number })?.code;
  return (
    code === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('Quota')
  );
}

function MapCameraSync({ lat, lng, panKey }: { lat: number; lng: number; panKey: number }) {
  const map = useMap();

  useEffect(() => {
    if (!map || panKey === 0) return;
    map.panTo({ lat, lng });
    if ((map.getZoom() ?? 0) < 15) {
      map.setZoom(16);
    }
  }, [map, lat, lng, panKey]);

  return null;
}

function PlacesSearchBox({
  onSelectPlace,
}: {
  onSelectPlace: (coords: { lat: number; lng: number; address: string }) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectPlace);

  useEffect(() => {
    onSelectRef.current = onSelectPlace;
  });

  const trimmed = query.trim();

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setSearchError('');
      setSearching(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setSearching(true);
      setSearchError('');

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: ['bd'],
        language: 'bn',
        region: 'BD',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setSearching(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setSearching(false);
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            setSearchError('ম্যাপ সার্চ লিমিট শেষ হয়েছে। সরাসরি ম্যাপে ট্যাপ করে পিন বসান।');
          } else {
            setSearchError('জায়গা খুঁজে পাওয়া যায়নি। আবার চেষ্টা করুন।');
          }
          console.error('Place autocomplete failed:', err);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setSearching(false);
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const handleSelect = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const predictionText = suggestion.placePrediction.text?.text ?? '';
      const place = suggestion.placePrediction.toPlace();

      try {
        await place.fetchFields({
          fields: ['location', 'formattedAddress', 'displayName'],
        });
        const loc = place.location;
        if (loc) {
          onSelectRef.current({
            lat: loc.lat(),
            lng: loc.lng(),
            address: place.formattedAddress || place.displayName || predictionText,
          });
        }
        setQuery('');
        setSuggestions([]);
        setSearchError('');
        sessionTokenRef.current = null;
        lastFetchedKeyRef.current = null;
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSearchError('লোকেশনের বিস্তারিত পাওয়া যায়নি।');
        console.error('Place details failed:', err);
      }
    },
    [placesLib],
  );

  return (
    <div className="relative flex flex-col gap-1">
      <div className="relative flex items-center">
        <span
          className="material-symbols-outlined absolute left-3 text-[18px] text-light-on-surface-variant pointer-events-none"
          aria-hidden="true"
        >
          search
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="এলাকা বা বাজার খুঁজুন (যেমন: মিরপুর ১০)..."
          className="w-full h-10 pl-9 pr-3 rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-body text-[13px] placeholder:text-light-outline focus:border-light-primary outline-none"
        />
      </div>

      {searching && (
        <span className="font-label text-[11px] text-light-on-surface-variant px-1">
          খোঁজা হচ্ছে...
        </span>
      )}

      {searchError && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="font-label text-[11px] text-light-error">{searchError}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setSearchError('');
              setRetryCount((c) => c + 1);
            }}
            className="font-label text-[11px] font-semibold text-light-primary underline shrink-0"
          >
            আবার চেষ্টা
          </button>
        </div>
      )}

      {suggestions.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded border border-light-outline-variant bg-light-surface-container-lowest shadow-lg divide-y divide-light-outline-variant/60 z-10">
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelect(suggestion)}
                  className="w-full px-3 py-2 text-left flex items-start gap-2 hover:bg-light-surface-container-low transition-colors"
                >
                  <span
                    className="material-symbols-outlined text-[16px] text-light-primary mt-0.5 shrink-0"
                    aria-hidden="true"
                  >
                    location_on
                  </span>
                  <span className="font-body text-[12px] text-light-on-surface line-clamp-2">
                    {pred.text.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function LocationPickerMap({ lat, lng, onChange }: LocationPickerMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [panKey, setPanKey] = useState(0);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');

  const safeLat = Number.isFinite(lat) ? lat : DEFAULT_CENTER.lat;
  const safeLng = Number.isFinite(lng) ? lng : DEFAULT_CENTER.lng;

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGpsError('এই ডিভাইসে GPS লোকেশন সাপোর্ট করে না।');
      return;
    }
    setGpsError('');
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        onChange({ lat: nextLat, lng: nextLng });
        setPanKey((k) => k + 1);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('লোকেশন পারমিশন চালু করে আবার চেষ্টা করুন।');
        } else if (err.code === err.TIMEOUT) {
          setGpsError('লোকেশন পাওয়া যেতে সময় লাগছে। আবার চেষ্টা করুন।');
        } else {
          setGpsError('বর্তমান লোকেশন পাওয়া যায়নি। ম্যাপে ট্যাপ করে পিন বসান।');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
    );
  };

  if (!apiKey) {
    return (
      <div className="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col items-center gap-gutter-xs text-center">
        <span className="material-symbols-outlined text-[24px] text-light-on-surface-variant" aria-hidden="true">
          map
        </span>
        <p className="font-body text-[12px] text-light-on-surface-variant">
          Google Maps API key পাওয়া যায়নি। নিচের বাটন থেকে বর্তমান GPS লোকেশন নিতে পারেন।
        </p>
        <button
          type="button"
          disabled={gpsLoading}
          onClick={handleUseCurrentLocation}
          className="inline-flex items-center gap-gutter-xs h-9 px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-[12px] font-semibold disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">my_location</span>
          <span>{gpsLoading ? 'নেওয়া হচ্ছে...' : 'আমার বর্তমান লোকেশন'}</span>
        </button>
        {gpsError && <span className="font-label text-[11px] text-light-error">{gpsError}</span>}
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={['marker', 'places']} language="bn" region="BD">
      <div className="flex flex-col gap-gutter-xs">
        <PlacesSearchBox
          onSelectPlace={({ lat: nextLat, lng: nextLng, address }) => {
            onChange({ lat: nextLat, lng: nextLng, address });
            setPanKey((k) => k + 1);
          }}
        />

        <div className="flex items-center justify-between gap-gutter-xs flex-wrap">
          <button
            type="button"
            disabled={gpsLoading}
            onClick={handleUseCurrentLocation}
            className="inline-flex items-center gap-gutter-xs h-8 px-gutter-sm rounded bg-light-primary/10 hover:bg-light-primary/15 border border-light-primary/25 text-light-primary font-label text-[12px] font-semibold transition-colors disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">my_location</span>
            <span>{gpsLoading ? 'GPS খোঁজা হচ্ছে...' : 'আমার বর্তমান লোকেশন'}</span>
          </button>

          <a
            href={`https://www.google.com/maps/search/?api=1&query=${safeLat.toFixed(6)},${safeLng.toFixed(6)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-label text-[12px] font-semibold text-light-primary hover:underline"
          >
            <span>Google Maps-এ খুলুন</span>
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">open_in_new</span>
          </a>
        </div>

        {gpsError && (
          <span className="font-label text-[11px] text-light-error">{gpsError}</span>
        )}

        <div className="w-full h-64 rounded border border-light-outline-variant overflow-hidden bg-light-surface-container-low">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat: safeLat, lng: safeLng }}
            defaultZoom={15}
            gestureHandling="greedy"
            disableDefaultUI={false}
            streetViewControl={false}
            mapTypeControl={false}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            onClick={(ev) => {
              const ll = ev.detail.latLng;
              if (!ll) return;
              onChange({ lat: ll.lat, lng: ll.lng });
            }}
            className="w-full h-full"
          >
            <MapCameraSync lat={safeLat} lng={safeLng} panKey={panKey} />
            <AdvancedMarker
              position={{ lat: safeLat, lng: safeLng }}
              draggable
              title="কর্মীর লোকেশন"
              onDragEnd={(ev) => {
                const ll = ev.latLng;
                if (!ll) return;
                onChange({ lat: ll.lat(), lng: ll.lng() });
              }}
            >
              <Pin background="#1D68F6" borderColor="#1E40AF" glyphColor="#FFFFFF" />
            </AdvancedMarker>
          </GoogleMap>
        </div>
        <span className="font-label text-[11px] text-light-on-surface-variant">
          ম্যাপে ট্যাপ করে অথবা নীল পিনটি টেনে সঠিক লোকেশন সেট করুন।
        </span>
      </div>
    </APIProvider>
  );
}
