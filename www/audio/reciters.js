/* Reciters and URL building. Audio is streamed from EveryAyah (per-ayah mp3); nothing is bundled in the app. */
export const BASE = 'https://everyayah.com/data/';

export const RECITERS = [
  { id: 'alafasy',  name: 'مشاري العفاسي',            folder: 'Alafasy_128kbps' },
  { id: 'husary',   name: 'محمود خليل الحصري',        folder: 'Husary_128kbps' },
  { id: 'minshawy', name: 'المنشاوي (مرتل)',          folder: 'Minshawy_Murattal_128kbps' },
  { id: 'basit',    name: 'عبد الباسط عبد الصمد (مرتل)', folder: 'Abdul_Basit_Murattal_192kbps' },
  { id: 'sudais',   name: 'عبد الرحمن السديس',        folder: 'Abdurrahmaan_As-Sudais_192kbps' },
  { id: 'shuraym',  name: 'سعود الشريم',              folder: 'Saood_ash-Shuraym_128kbps' },
  { id: 'muaiqly',  name: 'ماهر المعيقلي',            folder: 'MaherAlMuaiqly128kbps' },
  { id: 'hudhaify', name: 'علي الحذيفي',              folder: 'Hudhaify_128kbps' },
  { id: 'budair',   name: 'صلاح البدير',              folder: 'Salah_Al_Budair_128kbps' },
  { id: 'rifai',    name: 'هاني الرفاعي',             folder: 'Hani_Rifai_192kbps' },
  { id: 'ayyoub',   name: 'محمد أيوب',                folder: 'Muhammad_Ayyoub_128kbps' },
  { id: 'basfar',   name: 'عبد الله بصفر',            folder: 'Abdullah_Basfar_192kbps' },
  { id: 'ghamadi',  name: 'سعد الغامدي',              folder: 'Ghamadi_40kbps' },
  { id: 'ajamy',    name: 'أحمد العجمي',              folder: 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net' }
];

export const reciterById = id => RECITERS.find(r => r.id === id) || RECITERS[0];
const p3 = n => String(n).padStart(3, '0');

/** URL of one ayah recording; (1,1) is also the basmala recording used before other surahs. */
export const ayahUrl = (reciter, s, a) => `${BASE}${reciter.folder}/${p3(s)}${p3(a)}.mp3`;
