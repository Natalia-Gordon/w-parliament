# טופס יצירת קשר - Google Apps Script

הסקריפט מקבל את הטופס מהאתר ושולח מייל מחשבון **parlament.nashim@gmail.com**:

- מייל לכל הנמענים ברשימה (`RECIPIENTS`), כש-**Reply-To = כתובת השולחת/השולח**.
- מייל אישור אוטומטי לפונה.
- אימות reCAPTCHA v2 בצד השרת, honeypot, הגבלת קצב (פנייה אחת לדקה לכל כתובת מייל).

## 1. יצירת מפתחות reCAPTCHA

1. נכנסים מחשבון הניהול אל https://www.google.com/recaptcha/admin/create
2. סוג: **reCAPTCHA v2** ← **"I'm not a robot" Checkbox** (חשוב: לא Invisible ולא v3). דומיינים: `womenparliament.org` (ולבדיקות מקומיות גם `localhost`).
3. שומרים את **Site key** (ציבורי) ואת **Secret key** (סודי).

## 2. פריסת הסקריפט (מחשבון parlament.nashim@gmail.com)

1. נכנסים ל-https://script.google.com עם `parlament.nashim@gmail.com` ← **New project**.
2. מדביקים את `Code.gs` במקום הקוד הקיים. אופציונלי: ב-Project Settings מסמנים *Show "appsscript.json" manifest file* ומדביקים את `appsscript.json`.
3. **Project Settings → Script properties** ומוסיפים:
   - `RECIPIENTS` = `a@example.com, b@example.com` (רשימה מופרדת בפסיקים; אם ריק, ההודעות יגיעו לחשבון עצמו)
   - `RECAPTCHA_SECRET` = ה-Secret key
4. בוחרים בפונקציה `authorize` ולוחצים **Run**, ומאשרים הרשאות (שליחת מייל + בקשות חיצוניות).
5. אופציונלי: מריצים `testSend` ובודקים שהגיע מייל לנמענים ומייל אישור.
6. **Deploy → New deployment → Web app**:
   - Execute as: **Me** (parlament.nashim@gmail.com)
   - Who has access: **Anyone**
   - מעתיקים את כתובת ה-Web App (`https://script.google.com/macros/s/.../exec`).

> אחרי כל שינוי בקוד: **Deploy → Manage deployments → Edit → New version**, כדי שהכתובת תישאר זהה.
> שינוי ברשימת הנמענים לא דורש פריסה מחדש, מספיק לעדכן את `RECIPIENTS`.

## 3. חיבור לאתר

ב-GitHub: **Settings → Secrets and variables → Actions → Variables** ומוסיפים:

| Variable | ערך |
| --- | --- |
| `CONTACT_FORM_ENDPOINT` | כתובת ה-Web App |
| `RECAPTCHA_SITE_KEY` | ה-Site key |

אחר כך דוחפים ל-`main` (או מריצים את ה-workflow ידנית) והאתר ייבנה ויפרס מחדש.

לבדיקה מקומית:

```powershell
$env:CONTACT_FORM_ENDPOINT = "https://script.google.com/macros/s/.../exec"
$env:RECAPTCHA_SITE_KEY = "..."
npm run build
```

## מגבלות

- מכסת Gmail לחשבון רגיל: כ-100 נמענים ביום (כל פנייה = נמענים + אישור לפונה). בבדיקת המכסה: `MailApp.getRemainingDailyQuota()`.
- אין לשמור את `RECAPTCHA_SECRET` או את רשימת הנמענים בקוד/ב-git.
