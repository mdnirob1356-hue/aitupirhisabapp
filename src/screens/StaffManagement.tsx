import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { LocationPickerMap } from '../components/LocationPickerMap';
import { getInitials, toBanglaDigits } from '../constants/assets';
import { useStore } from '../context/StoreContext';
import { VALIDATION, type StaffMember } from '../types';

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('সঠিক ছবির ফাইল নির্বাচন করুন।'));
      img.onload = () => {
        const sizeCandidates = [
          { size: 160, quality: 0.72 },
          { size: 128, quality: 0.62 },
          { size: 96, quality: 0.55 },
        ];
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        for (const { size, quality } of sizeCandidates) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('ছবি প্রসেস করা যায়নি।'));
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length <= VALIDATION.MAX_PHOTO_DATA_LEN) {
            resolve(dataUrl);
            return;
          }
        }
        reject(new Error('ছবিটি অনেক বড়। অন্য একটি ছোট ছবি নির্বাচন করুন।'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function StaffManagement() {
  const { staff, saveStaff, saveStaffPin, deleteStaff } = useStore();
  const [search, setSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [photoInput, setPhotoInput] = useState('');
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [activeInput, setActiveInput] = useState(true);
  const [saving, setSaving] = useState(false);

  const [mapEmp, setMapEmp] = useState<StaffMember | null>(null);
  const [mapAddress, setMapAddress] = useState('');
  const [pinX, setPinX] = useState(50);
  const [pinY, setPinY] = useState(45);
  const [lat, setLat] = useState('23.8103');
  const [lng, setLng] = useState('90.4125');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone ?? '').toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q),
    );
  }, [staff, search]);

  const openNewModal = () => {
    setEditingId(null);
    setNameInput('');
    setPhoneInput('');
    setAddressInput('');
    setPhotoInput('');
    setPhotoError('');
    setActiveInput(true);
    setEditOpen(true);
  };

  const openEditModal = (emp: StaffMember) => {
    setEditingId(emp.id);
    setNameInput(emp.name);
    setPhoneInput(emp.phone ?? '');
    setAddressInput(emp.address);
    setPhotoInput(emp.photoUrl);
    setPhotoError('');
    setActiveInput(emp.active);
    setEditOpen(true);
  };

  const handlePickPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('শুধুমাত্র ছবির ফাইল নির্বাচন করুন।');
      return;
    }
    setPhotoError('');
    setPhotoLoading(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoInput(compressed);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'ছবি নেওয়া যায়নি।');
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleSaveStaff = async () => {
    if (saving || photoLoading || !nameInput.trim()) return;
    setSaving(true);
    try {
      await saveStaff({
        id: editingId ?? undefined,
        name: nameInput,
        phone: phoneInput,
        address: addressInput,
        photoUrl: photoInput,
        active: activeInput,
      });
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const openMapModal = (emp: StaffMember) => {
    setMapEmp(emp);
    setMapAddress(emp.address);
    setPinX(emp.pinX);
    setPinY(emp.pinY);
    setLat(emp.lat);
    setLng(emp.lng);
  };

  const handleMapChange = (coords: { lat: number; lng: number; address?: string }) => {
    setLat(coords.lat.toFixed(6));
    setLng(coords.lng.toFixed(6));
    if (coords.address) {
      setMapAddress(coords.address);
    }
  };

  const handleSavePin = async () => {
    if (!mapEmp || saving) return;
    setSaving(true);
    try {
      await saveStaffPin({ id: mapEmp.id, address: mapAddress, lat, lng, pinX, pinY });
      setMapEmp(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="font-headline text-[20px] font-semibold text-light-on-surface">
            সব কর্মীর তালিকা
          </h2>
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            ছবি, নাম, মোবাইল নাম্বার, ঠিকানা ও ম্যাপ পিন এডিট করুন
          </span>
        </div>
        <div className="flex items-center gap-gutter-sm shrink-0">
          <span className="inline-flex items-center px-gutter-sm py-1 rounded-tag bg-light-surface-container border border-light-outline-variant text-light-on-surface font-label text-[12px] font-medium tabular-nums">
            {toBanglaDigits(staff.length)} জন কর্মী
          </span>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-gutter-xs h-9 px-gutter-md rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors font-label text-[12px] font-semibold whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
            <span>নতুন কর্মী</span>
          </button>
        </div>
      </div>

      <label className="relative flex items-center">
        <span className="material-symbols-outlined absolute left-3 text-light-on-surface-variant text-[18px] pointer-events-none" aria-hidden="true">
          search
        </span>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="কর্মীর নাম, নাম্বার বা ঠিকানা খুঁজুন..."
          className="w-full h-11 pl-10 pr-gutter-md rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-body text-[14px] placeholder:text-light-outline focus:border-light-primary outline-none"
        />
      </label>

      {filtered.length === 0 ? (
        <div className="p-gutter-xl rounded-lg bg-light-surface-container-lowest border border-light-outline-variant text-center flex flex-col items-center gap-gutter-sm">
          <span className="material-symbols-outlined text-[28px] text-light-on-surface-variant" aria-hidden="true">search_off</span>
          <p className="font-body text-[14px] text-light-on-surface-variant">কোনো কর্মী পাওয়া যায়নি।</p>
        </div>
      ) : (
        <section aria-label="কর্মীদের তালিকা" className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
          {filtered.map((emp) => (
            <article
              key={emp.id}
              className="p-gutter-lg rounded-lg bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-gutter-md justify-between"
            >
              <div className="flex items-start justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-md min-w-0">
                  {emp.photoUrl ? (
                    <img
                      src={emp.photoUrl}
                      alt={emp.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded object-cover border border-light-outline-variant shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded bg-light-primary-container text-light-on-primary-container flex items-center justify-center shrink-0 font-title text-[16px] font-semibold">
                      {emp.initials}
                    </div>
                  )}
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <div className="flex items-center gap-gutter-sm flex-wrap">
                      <h3 className="font-title text-[16px] font-semibold text-light-on-surface truncate">{emp.name}</h3>
                      <span
                        className={`inline-flex items-center px-gutter-sm py-0.5 rounded-tag border border-light-outline-variant font-label text-[12px] font-medium ${
                          emp.active ? 'bg-light-primary/10 text-light-primary' : 'bg-light-surface-container text-light-on-surface-variant'
                        }`}
                      >
                        {emp.active ? 'সক্রিয়' : 'বিরতি'}
                      </span>
                    </div>
                    {emp.phone && (
                      <a
                        href={`tel:${emp.phone}`}
                        className="inline-flex items-center gap-gutter-xs font-code text-[12px] font-semibold text-light-primary hover:underline w-fit"
                      >
                        <span className="material-symbols-outlined text-[15px] shrink-0" aria-hidden="true">
                          call
                        </span>
                        <span className="tabular-nums">{emp.phone}</span>
                      </a>
                    )}
                    <div className="flex items-center gap-gutter-xs min-w-0">
                      <span className="material-symbols-outlined text-[15px] text-light-primary shrink-0" aria-hidden="true">
                        location_on
                      </span>
                      <p className="font-label text-[12px] font-medium text-light-on-surface-variant truncate">{emp.address}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
                <div className="flex items-center gap-gutter-xs min-w-0">
                  <button
                    type="button"
                    onClick={() => openMapModal(emp)}
                    className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1.5 rounded-tag bg-light-surface-container-low hover:bg-light-surface-container border border-light-outline-variant text-light-primary transition-colors min-w-0"
                  >
                    <span className="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
                      {emp.pinned ? 'pin_drop' : 'add_location_alt'}
                    </span>
                    <span className="font-code text-[12px] font-semibold tabular-nums truncate">
                      {emp.pinned ? `${emp.lat}°N, ${emp.lng}°E` : 'ম্যাপ পিন'}
                    </span>
                  </button>
                  {emp.phone && (
                    <a
                      href={`tel:${emp.phone.replace(/[^0-9+]/g, '')}`}
                      aria-label={`${emp.name}-কে কল করুন`}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-tag bg-light-primary/10 hover:bg-light-primary/20 border border-light-primary/25 text-light-primary transition-colors shrink-0"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        call
                      </span>
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-gutter-xs shrink-0">
                  {confirmDeleteId === emp.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void deleteStaff(emp.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-gutter-sm py-1.5 rounded-tag bg-light-error text-light-on-error font-label text-[12px] font-semibold"
                      >
                        মুছে ফেলুন
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-gutter-sm py-1.5 rounded-tag border border-light-outline-variant bg-light-surface-container-lowest font-label text-[12px]"
                      >
                        না
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(emp)}
                        className="inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-tag bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
                        <span className="font-label text-[12px] font-semibold">এডিট</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(emp.id)}
                        aria-label={`${emp.name} মুছুন`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-tag bg-light-error-container text-light-on-error-container hover:opacity-90"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

      {editOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-emp-modal-title"
            className="fixed inset-0 z-50 bg-scrim flex items-start justify-center overflow-y-auto p-page-margin pt-6 sm:pt-12"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditOpen(false);
            }}
          >
            <div className="w-full max-w-md rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between gap-gutter-sm">
              <h3 id="edit-emp-modal-title" className="font-title text-[16px] font-semibold text-light-on-surface">
                {editingId ? 'কর্মী এডিট করুন' : 'নতুন কর্মী যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="বন্ধ করুন"
                className="inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="flex items-center gap-gutter-md">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handlePickPhoto(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="গ্যালারি থেকে ছবি নির্বাচন করুন"
                className="relative w-16 h-16 rounded-lg bg-light-primary-container text-light-on-primary-container flex items-center justify-center shrink-0 overflow-hidden border border-light-outline-variant hover:border-light-primary transition-colors"
              >
                {photoInput ? (
                  <img src={photoInput} alt="কর্মীর ছবি" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <span className="font-title text-[18px] font-semibold">{getInitials(nameInput)}</span>
                )}
                <span className="absolute bottom-0 right-0 w-6 h-6 rounded-tl-md bg-light-primary text-light-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">photo_camera</span>
                </span>
              </button>
              <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                  কর্মীর ছবি (ঐচ্ছিক)
                </span>
                <div className="flex items-center gap-gutter-xs flex-wrap">
                  <button
                    type="button"
                    disabled={photoLoading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-gutter-xs h-9 px-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-primary font-label text-[12px] font-semibold transition-colors disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      photo_library
                    </span>
                    <span>{photoLoading ? 'নেওয়া হচ্ছে...' : 'গ্যালারি থেকে ছবি'}</span>
                  </button>
                  {photoInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoInput('');
                        setPhotoError('');
                      }}
                      className="inline-flex items-center justify-center h-9 px-gutter-sm rounded bg-light-error-container text-light-on-error-container font-label text-[12px] font-semibold hover:opacity-90"
                    >
                      সরান
                    </button>
                  )}
                </div>
                {photoError && (
                  <span className="font-label text-[11px] text-light-error">{photoError}</span>
                )}
              </div>
            </div>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">কর্মীর নাম</span>
              <input
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="কর্মীর নাম লিখুন..."
                className="w-full h-11 px-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-body text-[14px] focus:border-light-primary outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">মোবাইল নাম্বার (ঐচ্ছিক)</span>
              <input
                type="tel"
                inputMode="tel"
                maxLength={VALIDATION.MAX_PHONE_LEN}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value.replace(/[^0-9+\-\s()]/g, ''))}
                placeholder="01XXXXXXXXX"
                className="w-full h-11 px-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-code text-[14px] tabular-nums focus:border-light-primary outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">ঠিকানা (Address)</span>
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="বাসা, রোড, এলাকা লিখুন..."
                className="w-full h-11 px-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-body text-[14px] focus:border-light-primary outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant cursor-pointer">
              <span className="font-label text-[13px] font-medium text-light-on-surface">কর্মী সক্রিয় (Active)</span>
              <input
                type="checkbox"
                checked={activeInput}
                onChange={(e) => setActiveInput(e.target.checked)}
                className="w-5 h-5 rounded accent-[#2563EB]"
              />
            </label>
            <div className="flex items-center justify-between gap-gutter-sm pt-gutter-xs">
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    void deleteStaff(editingId);
                    setEditOpen(false);
                  }}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded bg-light-error-container text-light-on-error-container font-label text-[13px] font-semibold"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
                  <span>মুছুন</span>
                </button>
              )}
              <div className="flex items-center gap-gutter-sm ml-auto">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-gutter-md py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-[14px] font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={saving || photoLoading || !nameInput.trim()}
                  onClick={() => void handleSaveStaff()}
                  className="px-gutter-lg py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-[14px] font-semibold disabled:opacity-60"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </div>
            </div>
          </div>,
          document.body,
        )}

      {mapEmp &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="map-modal-title"
            className="fixed inset-0 z-50 bg-scrim flex items-start sm:items-center justify-center overflow-y-auto p-page-margin pt-6 sm:pt-page-margin"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMapEmp(null);
            }}
          >
            <div className="w-full max-w-md rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between gap-gutter-sm">
              <div className="flex flex-col min-w-0">
                <h3 id="map-modal-title" className="font-title text-[16px] font-semibold text-light-on-surface">
                  লোকেশন সেট করুন
                </h3>
                <span className="font-label text-[12px] text-light-on-surface-variant truncate">{mapEmp.name}</span>
              </div>
              <div className="flex items-center gap-gutter-xs shrink-0">
                {mapEmp.phone && (
                  <a
                    href={`tel:${mapEmp.phone.replace(/[^0-9+]/g, '')}`}
                    aria-label={`${mapEmp.name}-কে কল করুন`}
                    className="inline-flex items-center justify-center w-9 h-9 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">call</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setMapEmp(null)}
                  aria-label="বন্ধ করুন"
                  className="inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
                </button>
              </div>
            </div>
            {mapEmp.phone && (
              <a
                href={`tel:${mapEmp.phone.replace(/[^0-9+]/g, '')}`}
                className="flex items-center justify-between gap-gutter-sm px-gutter-md py-2.5 rounded border border-light-primary/25 bg-light-primary/10 hover:bg-light-primary/15 text-light-primary transition-colors"
              >
                <span className="inline-flex items-center gap-gutter-xs font-code text-[13px] font-semibold tabular-nums">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">call</span>
                  <span>{mapEmp.phone}</span>
                </span>
                <span className="font-label text-[12px] font-semibold">কল করুন</span>
              </a>
            )}
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">ঠিকানা (Address)</span>
              <input
                type="text"
                value={mapAddress}
                onChange={(e) => setMapAddress(e.target.value)}
                placeholder="বাসা, রোড, এলাকা লিখুন..."
                className="w-full h-11 px-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-body text-[14px] focus:border-light-primary outline-none"
              />
            </label>
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between gap-gutter-xs">
                <span className="font-label text-[12px] font-medium text-light-on-surface-variant">লাইভ ম্যাপে লোকেশন</span>
                <span className="font-code text-[12px] font-semibold tabular-nums text-light-primary">
                  {lat}° N, {lng}° E
                </span>
              </div>
              <LocationPickerMap
                lat={Number.parseFloat(lat) || 23.8103}
                lng={Number.parseFloat(lng) || 90.4125}
                onChange={handleMapChange}
              />
            </div>
            <div className="flex items-center justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                onClick={() => setMapEmp(null)}
                className="px-gutter-md py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-[14px] font-semibold"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePin()}
                className="px-gutter-lg py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-[14px] font-semibold disabled:opacity-60"
              >
                লোকেশন সংরক্ষণ করুন
              </button>
            </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
