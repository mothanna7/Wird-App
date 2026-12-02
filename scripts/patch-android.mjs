// Adds the permissions the app needs to the generated Android manifest. Safe to run repeatedly.
// CI runs it right after `npx cap add android`, so nothing under android/ has to be committed.
import fs from 'node:fs';
const file = 'android/app/src/main/AndroidManifest.xml';
if (!fs.existsSync(file)) { console.error('missing ' + file + ' (run `npx cap add android` first)'); process.exit(1); }
let x = fs.readFileSync(file, 'utf8');
const perms = ['android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.VIBRATE',
  'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.POST_NOTIFICATIONS'];
let added = [];
for (const p of perms) {
  if (x.includes(`android:name="${p}"`)) continue;
  x = x.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
  added.push(p);
}
fs.writeFileSync(file, x);
console.log(added.length ? 'added: ' + added.join(', ') : 'permissions already present');
