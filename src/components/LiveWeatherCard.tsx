import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Flame,
  MapPin,
  Moon,
  RefreshCw,
  Search,
  Snowflake,
  Sun,
  Wind,
} from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import { weatherApi } from '../lib/api.ts';
import { formatDateShort } from '../lib/farmCalculations.ts';
import {
  BD_DISTRICT_PRESETS,
  DEFAULT_WEATHER_THRESHOLDS,
  describeWeatherCode,
  evaluateShedAlert,
  type FarmWeatherContext,
  formatHourShort,
  type WeatherAlertSeverity,
} from '../lib/farmWeather.ts';
import type {
  WeatherForecastResponse,
  WeatherLocation,
  WeatherSearchResult,
} from '../types/farm.ts';
import { HairlineWeatherHorizon, useHairlinePointer } from './HairlineArtwork.tsx';
import { Modal } from './Modal.tsx';

interface LiveWeatherCardProps {
  lang: Lang;
  t: (k: TranslationKey) => string;
  farmContext: FarmWeatherContext;
}

const WEATHER_CACHE_KEY = 'khamaar_weather_cache_v2';

function readCachedWeather(): WeatherForecastResponse | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherForecastResponse;
    if (parsed?.current && parsed?.location) {
      return {
        ...parsed,
        hourly: Array.isArray(parsed.hourly) ? parsed.hourly : [],
        daily: Array.isArray(parsed.daily) ? parsed.daily : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedWeather(data: WeatherForecastResponse) {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function getSeverityAccent(severity: WeatherAlertSeverity) {
  switch (severity) {
    case 'heat_danger':
      return {
        titleText: 'text-red-600',
        tone: 'warm' as const,
        Icon: Flame,
      };
    case 'heat_warn':
      return {
        titleText: 'text-amber-700',
        tone: 'warm' as const,
        Icon: Sun,
      };
    case 'cold_danger':
      return {
        titleText: 'text-sky-700',
        tone: 'cool' as const,
        Icon: Snowflake,
      };
    case 'cold_warn':
      return {
        titleText: 'text-amber-700',
        tone: 'cool' as const,
        Icon: AlertTriangle,
      };
    case 'rain_warn':
      return {
        titleText: 'text-sky-700',
        tone: 'rain' as const,
        Icon: CloudRain,
      };
    case 'optimal':
    default:
      return {
        titleText: 'text-emerald-700',
        tone: 'optimal' as const,
        Icon: CheckCircle2,
      };
  }
}

function WeatherConditionIcon({
  code,
  isDay = true,
  className = 'w-5 h-5',
}: {
  code: number;
  isDay?: boolean;
  className?: string;
}) {
  if (code >= 95) return <CloudLightning className={`${className} text-amber-600`} />;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className={`${className} text-sky-600`} />;
  }
  if (code === 45 || code === 48) return <CloudFog className={`${className} text-slate-500`} />;
  if (code === 3) return <Cloud className={`${className} text-slate-500`} />;
  if (code === 1 || code === 2) return <CloudSun className={`${className} text-amber-500`} />;
  return isDay ? (
    <Sun className={`${className} text-amber-500`} />
  ) : (
    <Moon className={`${className} text-slate-600`} />
  );
}

export function LiveWeatherCard({ lang, t, farmContext }: LiveWeatherCardProps) {
  const [weather, setWeather] = useState<WeatherForecastResponse | null>(() => readCachedWeather());
  const [loading, setLoading] = useState<boolean>(() => !readCachedWeather());
  const [refreshing, setRefreshing] = useState(false);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [error, setError] = useState('');
  const [outlookMode, setOutlookMode] = useState<'hourly' | 'daily'>('hourly');
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const { offset, onPointerMove, onPointerLeave } = useHairlinePointer();

  // Location modal state
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<WeatherSearchResult[]>([]);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState('');

  const loadWeather = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else if (!readCachedWeather()) {
        setLoading(true);
      }
      setError('');

      try {
        const fresh = await weatherApi.getForecast(forceRefresh);
        setWeather(fresh);
        writeCachedWeather(fresh);
        setUsingOfflineCache(false);
      } catch (err) {
        const cached = readCachedWeather();
        if (cached) {
          setWeather(cached);
          setUsingOfflineCache(true);
        } else {
          setError(err instanceof Error ? err.message : t('weatherError'));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t]
  );

  useEffect(() => {
    loadWeather(false);
  }, [loadWeather]);

  async function handleSelectLocation(loc: WeatherLocation) {
    setSavingLocation(true);
    setLocationError('');
    try {
      const updated = await weatherApi.saveLocation(loc);
      setWeather(updated);
      writeCachedWeather(updated);
      setUsingOfflineCache(false);
      setLocationModalOpen(false);
      setSearchQuery('');
      setSearchResults([]);
    } catch (err) {
      setLocationError(err instanceof Error ? err.message : t('weatherError'));
    } finally {
      setSavingLocation(false);
    }
  }

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    setLocationError('');
    try {
      const res = await weatherApi.searchLocations(q);
      setSearchResults(res.results);
      if (res.results.length === 0) {
        setLocationError(
          lang === 'bn' ? 'কোনো এলাকা পাওয়া যায়নি, ইংরেজিতে চেষ্টা করুন।' : 'No matching locations found.'
        );
      }
    } catch (err) {
      setLocationError(err instanceof Error ? err.message : t('weatherError'));
    } finally {
      setSearching(false);
    }
  }

  function handleUseGps() {
    if (!('geolocation' in navigator)) {
      setLocationError(
        lang === 'bn'
          ? 'এই ব্রাউজারে GPS লোকেশন সাপোর্ট নেই।'
          : 'GPS geolocation is not supported by this browser.'
      );
      return;
    }
    setSavingLocation(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleSelectLocation({
          name: 'GPS',
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
      },
      () => {
        setSavingLocation(false);
        setLocationError(
          lang === 'bn'
            ? 'GPS অনুমতি পাওয়া যায়নি — নিচ থেকে জেলা বাছাই করুন।'
            : 'Location permission denied — pick a district below.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  }

  const alert = weather ? evaluateShedAlert(weather, farmContext, lang) : null;
  const accent = alert ? getSeverityAccent(alert.severity) : null;
  const AlertIcon = accent?.Icon ?? CheckCircle2;
  const showMobileDetails = mobileExpanded || (alert ? alert.severity !== 'optimal' : false);

  return (
    <>
      <section
        aria-label={t('weatherTitle')}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-6"
      >
        {/* Header Bar */}
        <div className="flex items-start sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight text-slate-900">
                {t('weatherTitle')}
              </h2>
              {weather && (
                <button
                  type="button"
                  onClick={() => {
                    setLocationError('');
                    setLocationModalOpen(true);
                  }}
                  className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 active:bg-slate-200 text-xs font-medium text-slate-800 max-w-full"
                >
                  <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                  <span className="truncate max-w-[140px]">{weather.location.name}</span>
                </button>
              )}
            </div>
            {weather && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                <span className="hidden sm:inline-flex items-center gap-1 font-medium text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{weather.location.name}</span>
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>{describeWeatherCode(weather.current.weatherCode, lang)}</span>
                {usingOfflineCache && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">{t('weatherOfflineCached')}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setLocationError('');
                setLocationModalOpen(true);
              }}
              className="hidden sm:inline-flex min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>{t('weatherChangeLocation')}</span>
            </button>
            <button
              type="button"
              onClick={() => loadWeather(true)}
              disabled={refreshing || loading}
              aria-label={t('weatherRefresh')}
              title={t('weatherRefresh')}
              className="h-11 w-11 sm:h-auto sm:w-auto sm:min-h-[40px] sm:px-3 sm:py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 active:bg-slate-200 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-600 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">{t('weatherRefresh')}</span>
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && !weather && (
          <div className="mt-4 py-6 text-sm text-slate-500">{t('weatherLoading')}</div>
        )}

        {/* Error State without Cache */}
        {!loading && error && !weather && (
          <div className="mt-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100">
            <p className="text-sm text-red-700">{t('weatherError')}</p>
            <button
              type="button"
              onClick={() => loadWeather(true)}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              {t('weatherRetry')}
            </button>
          </div>
        )}

        {/* Populated Weather + Shed Risk Assessment */}
        {weather && alert && accent && (
          <div className="mt-3 sm:mt-4 pt-3 sm:pt-4 border-t border-slate-100 space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
              {/* Left: Current Live Metrics + Cursor-Reactive Atmospheric Horizon */}
              <div className="lg:col-span-5 space-y-3 sm:space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <WeatherConditionIcon
                      code={weather.current.weatherCode}
                      isDay={weather.current.isDay}
                      className="w-10 h-10 shrink-0"
                    />
                    <div>
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">
                          {weather.current.temperatureC}°C
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {t('weatherFeelsLike')}: {weather.current.apparentTempC}°C
                        </span>
                      </div>
                    </div>
                  </div>
                  <HairlineWeatherHorizon
                    tone={accent.tone}
                    offset={offset}
                    className="hidden sm:block w-36 h-12 shrink-0"
                  />
                </div>

                {/* Live Environmental Readings (Borderless tonal cells on phone, hairline strip on PC) */}
                <div className="grid grid-cols-3 divide-x divide-slate-200/70 bg-slate-50/90 sm:bg-transparent rounded-xl sm:rounded-none py-2.5 sm:py-0 sm:pt-3 sm:border-t sm:border-slate-100">
                  <div className="px-2 sm:pl-0 sm:pr-3 text-center sm:text-left">
                    <div className="flex items-center justify-center sm:justify-start gap-1 text-[11px] sm:text-xs text-slate-500">
                      <Droplets className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>{t('weatherHumidity')}</span>
                    </div>
                    <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {weather.current.humidityPct}%
                    </div>
                  </div>
                  <div className="px-2 sm:px-3 text-center sm:text-left">
                    <div className="flex items-center justify-center sm:justify-start gap-1 text-[11px] sm:text-xs text-slate-500">
                      <Wind className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>{t('weatherWind')}</span>
                    </div>
                    <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {weather.current.windKmh} km/h
                    </div>
                  </div>
                  <div className="px-2 sm:pl-3 sm:pr-0 text-center sm:text-left">
                    <div className="flex items-center justify-center sm:justify-start gap-1 text-[11px] sm:text-xs text-slate-500">
                      <CloudRain className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>{t('weatherRainChance')}</span>
                    </div>
                    <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {weather.daily[0]?.precipitationProbPct ?? 0}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Poultry Shed Risk Status, Peak Window & Farm-Specific Advice */}
              <div className="lg:col-span-7 lg:pl-6 lg:border-l lg:border-slate-100 space-y-3">
                <div className="bg-slate-50/90 sm:bg-transparent rounded-xl sm:rounded-none p-3.5 sm:p-0 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <AlertIcon className={`w-5 h-5 mt-0.5 shrink-0 ${accent.titleText}`} />
                    <div>
                      <h3 className={`text-sm sm:text-base font-semibold ${accent.titleText}`}>
                        {alert.title}
                      </h3>
                      <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {alert.subtitle}
                      </p>
                    </div>
                  </div>

                  {alert.peakWindowNote && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 pt-1">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{alert.peakWindowNote}</span>
                    </div>
                  )}
                </div>

                {/* Mobile expand toggle when weather is optimal */}
                {alert.severity === 'optimal' && (
                  <button
                    type="button"
                    onClick={() => setMobileExpanded((prev) => !prev)}
                    className="sm:hidden w-full min-h-[44px] px-3 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] active:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>
                      {mobileExpanded
                        ? lang === 'bn'
                          ? 'পূর্বাভাস ও করণীয় লুকান'
                          : 'Hide forecast & tips'
                        : lang === 'bn'
                        ? '২৪ ঘণ্টার পূর্বাভাস ও করণীয় দেখুন'
                        : 'Show 24h forecast & tips'}
                    </span>
                    {mobileExpanded ? (
                      <ChevronUp className="w-4 h-4 text-emerald-800" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-emerald-800" />
                    )}
                  </button>
                )}

                <div className={`${showMobileDetails ? 'block' : 'hidden sm:block'} pt-2 border-t border-slate-100`}>
                  <div className="text-xs font-semibold text-slate-500 mb-2">
                    {t('weatherActionsHeading')}
                  </div>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {alert.actions.map((step, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono text-xs text-slate-400 mt-0.5 shrink-0">
                          {i + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {alert.farmTips.length > 0 && (
                  <div className={`${showMobileDetails ? 'block' : 'hidden sm:block'} pt-2 border-t border-slate-100 space-y-1.5`}>
                    {alert.farmTips.map((tip, idx) => (
                      <div
                        key={idx}
                        className="text-xs font-medium text-amber-800 flex items-start gap-1.5"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                        <span>{tip}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Full-Width Strip: Next 24h Hourly Timeline vs 3-Day Outlook */}
            {(weather.hourly.length > 0 || weather.daily.length > 0) && (
              <div className={`${showMobileDetails ? 'block' : 'hidden sm:block'} pt-4 border-t border-slate-100 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    {outlookMode === 'hourly' ? t('weatherHourly24h') : t('weatherForecast3Day')}
                  </span>

                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setOutlookMode('hourly')}
                      className={`min-h-[34px] sm:min-h-[30px] px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                        outlookMode === 'hourly'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t('weatherTabHourly')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutlookMode('daily')}
                      className={`min-h-[34px] sm:min-h-[30px] px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                        outlookMode === 'daily'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t('weatherTab3Day')}
                    </button>
                  </div>
                </div>

                {outlookMode === 'hourly' && weather.hourly.length > 0 ? (
                  <div className="grid grid-cols-4 sm:grid-cols-8 divide-x divide-slate-100 border-t border-slate-100 pt-3 gap-y-3">
                    {weather.hourly.map((slot) => {
                      const isHot = slot.temperatureC >= DEFAULT_WEATHER_THRESHOLDS.heatWarnAt;
                      const isVeryHot =
                        slot.temperatureC >= DEFAULT_WEATHER_THRESHOLDS.heatWarnAt + 4;
                      const isCold = slot.temperatureC <= DEFAULT_WEATHER_THRESHOLDS.coldWarnAt;
                      const isVeryCold =
                        slot.temperatureC <= DEFAULT_WEATHER_THRESHOLDS.coldWarnAt - 5;
                      const barColor = isVeryHot
                        ? 'bg-red-600'
                        : isHot
                        ? 'bg-amber-600'
                        : isVeryCold
                        ? 'bg-sky-600'
                        : isCold
                        ? 'bg-sky-500'
                        : 'bg-emerald-600';
                      const hourNum = Number(slot.time.slice(11, 13));
                      const slotIsDay = Number.isFinite(hourNum) ? hourNum >= 6 && hourNum < 18 : true;

                      return (
                        <div
                          key={slot.time}
                          className="px-2 first:pl-0 flex flex-col items-center text-center gap-1.5"
                        >
                          <span className="text-[11px] text-slate-500 whitespace-nowrap">
                            {formatHourShort(slot.time, lang)}
                          </span>
                          <WeatherConditionIcon
                            code={slot.weatherCode}
                            isDay={slotIsDay}
                            className="w-4 h-4"
                          />
                          <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900">
                            {slot.temperatureC}°
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-500">
                            {slot.humidityPct}% RH
                          </span>
                          <div className={`w-8 h-1 rounded-full ${barColor}`} aria-hidden="true" />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 border-t border-slate-100 pt-3">
                    {weather.daily.map((day, idx) => (
                      <div
                        key={day.date}
                        className="py-2 sm:py-0 sm:px-4 first:sm:pl-0 last:sm:pr-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <WeatherConditionIcon code={day.weatherCode} className="w-4 h-4 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800">
                              {idx === 0
                                ? lang === 'bn'
                                  ? 'আজ'
                                  : 'Today'
                                : formatDateShort(day.date)}
                            </div>
                            <div className="text-slate-500 truncate">
                              {describeWeatherCode(day.weatherCode, lang)}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="font-semibold text-slate-900">
                            {day.tempMinC}° / {day.tempMaxC}°C
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t('weatherRainChance')}: {day.precipitationProbPct}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Farm Location Selector Modal */}
      <Modal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        title={t('weatherLocationModalTitle')}
      >
        <div className="space-y-4">
          <button
            type="button"
            onClick={handleUseGps}
            disabled={savingLocation}
            className="w-full min-h-[46px] px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>{t('weatherUseGpsBtn')}</span>
          </button>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('weatherSearchPlaceholder')}
              className="flex-1 min-h-[46px] sm:min-h-[42px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              disabled={searching || searchQuery.trim().length < 2}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span>{t('weatherSearchBtn')}</span>
            </button>
          </form>

          {locationError && <p className="text-xs text-red-600 font-medium">{locationError}</p>}

          {searchResults.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200/85 rounded-xl overflow-hidden">
              {searchResults.map((item, idx) => {
                const label = [item.name, item.admin1, item.country].filter(Boolean).join(', ');
                return (
                  <button
                    key={`${item.latitude}-${item.longitude}-${idx}`}
                    type="button"
                    disabled={savingLocation}
                    onClick={() =>
                      handleSelectLocation({
                        name: label,
                        latitude: item.latitude,
                        longitude: item.longitude,
                      })
                    }
                    className="w-full min-h-[46px] text-left px-3.5 py-2.5 text-sm text-slate-800 hover:bg-emerald-50 transition-colors flex items-center justify-between gap-2 disabled:opacity-50"
                  >
                    <span className="truncate">{label}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {item.latitude.toFixed(2)}, {item.longitude.toFixed(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-500 mb-2.5">
              {t('weatherQuickDistricts')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {BD_DISTRICT_PRESETS.map((preset) => {
                const shortName = preset.name.replace(', Bangladesh', '');
                const active = weather?.location.name === preset.name;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={savingLocation}
                    onClick={() => handleSelectLocation(preset)}
                    className={`min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-medium rounded-xl text-left transition-colors leading-snug ${
                      active
                        ? 'bg-[#EAF0EC] text-emerald-950 font-semibold'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
