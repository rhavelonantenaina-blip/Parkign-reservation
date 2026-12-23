import { useState } from 'react';
import {
  CalendarCheck,
  CarFront,
  Globe,
  Heart,
  LayoutGrid,
  LogIn,
  LogOut,
  MapPin,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AppTab,
  AuthUserSummary,
  DriverPreferences,
  Lang,
  VehicleCategory,
} from '@backend';
import { VEHICLE_MEDIA_LIST } from '../constants/vehicleMedia';
import { VehiclePhoto } from './VehiclePhoto';

interface MobileDriverDrawerProps {
  open: boolean;
  lang: Lang;
  user: AuthUserSummary | null;
  prefs: DriverPreferences;
  activeTab: AppTab;
  onClose: () => void;
  onSelectTab: (tab: AppTab) => void;
  onToggleLang: () => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onSignOut: () => Promise<void>;
  onUpdateVehicle: (vehicleType: VehicleCategory, plateNumber: string) => void;
}


export function MobileDriverDrawer({
  open,
  lang,
  user,
  prefs,
  activeTab,
  onClose,
  onSelectTab,
  onToggleLang,
  onOpenAuth,
  onSignOut,
  onUpdateVehicle,
}: MobileDriverDrawerProps) {
  const isFr = lang === 'fr';
  const [plateDraft, setPlateDraft] = useState(prefs.plateNumber);

  if (!open) return null;

  const navItems: Array<{ id: AppTab; label: string; icon: typeof MapPin }> = [
    { id: 'map', label: isFr ? 'Carte & Explorer' : 'Explore & Map', icon: MapPin },
    { id: 'grid', label: isFr ? 'Grille 30 places' : '30-Spot Grid', icon: LayoutGrid },
    {
      id: 'reservations',
      label: isFr ? 'Mes réservations' : 'My Reservations',
      icon: CalendarCheck,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border-r border-zinc-200 text-zinc-900 w-80 max-w-[86vw] h-full p-5 flex flex-col justify-between shadow-2xl overflow-y-auto">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-zinc-900 text-white font-mono text-sm font-bold flex items-center justify-center relative">
                P
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 absolute -top-0.5 -right-0.5" />
              </span>
              <div>
                <div className="font-display text-base font-bold text-zinc-900">
                  ParkGrid
                </div>
                <div className="text-[11px] text-zinc-500">
                  Antananarivo · MGA
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={isFr ? 'Fermer le menu' : 'Close menu'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-semibold text-zinc-900 truncate">
              {user
                ? user.displayName || user.email
                : isFr
                  ? 'Compte requis pour réserver'
                  : 'Account required to book'}
            </div>
            <div className="text-[11px] text-zinc-500 flex items-center gap-2">
              <Heart className="w-3.5 h-3.5 text-red-500" />
              <span>
                {prefs.favoriteGarageIds.length}{' '}
                {isFr ? 'parking(s) favori(s)' : 'favorite site(s)'}
              </span>
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  void onSignOut();
                  onClose();
                }}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-full"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isFr ? 'Déconnexion' : 'Sign out'}</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth('login');
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-300 rounded-full transition-colors whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Connexion' : 'Login'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth('signup');
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Créer' : 'Sign up'}</span>
                </button>
              </div>
            )}
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    onClose();
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-zinc-200 pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <CarFront className="w-4 h-4 text-zinc-700" />
              <span>{isFr ? 'Mon véhicule' : 'My vehicle'}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {VEHICLE_MEDIA_LIST.map((v) => {
                const active = prefs.vehicleType === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onUpdateVehicle(v.id, plateDraft)}
                    className={`p-1.5 rounded-xl text-left border transition-colors flex flex-col gap-1.5 ${
                      active
                        ? 'bg-zinc-900 border-zinc-900 text-white font-semibold'
                        : 'bg-[#f6f6f4] border-zinc-200 text-zinc-800 hover:bg-zinc-100'
                    }`}
                  >
                    <VehiclePhoto
                      vehicleType={v.id}
                      lang={lang}
                      className="w-full aspect-[4/3] rounded-lg"
                    />
                    <span className="px-1 pb-0.5 text-[11px] truncate block">
                      {isFr ? v.labelFr : v.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="block space-y-1 text-[11px] text-zinc-500">
              <span>{isFr ? 'Plaque d’immatriculation' : 'License plate'}</span>
              <input
                type="text"
                value={plateDraft}
                maxLength={16}
                placeholder="ex : 1234 TBA"
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setPlateDraft(val);
                  onUpdateVehicle(prefs.vehicleType, val);
                }}
                className="w-full px-3 py-2 min-h-[40px] font-mono text-xs bg-[#f6f6f4] border border-zinc-200 rounded-xl text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleLang}
          className="mt-6 w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
        >
          <Globe className="w-4 h-4" />
          <span>{isFr ? 'Switch to English' : 'Passer en Français'}</span>
        </button>
      </div>

      <button
        type="button"
        aria-label={isFr ? 'Fermer' : 'Close'}
        onClick={onClose}
        className="flex-1 cursor-default"
      />
    </div>
  );
}
