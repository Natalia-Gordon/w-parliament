# טופס יצירת קשר - Google Apps Script

הסקריפט מקבל את הטופס מהאתר ושולח מייל מחשבון **parlament.nashim@gmail.com**:

- מייל לכל הנמענים ברשימה (`RECIPIENTS`), כש-**Reply-To = כתובת השולחת/השולח**.
- מייל אישור אוטומטי לפונה.
- אימות reCAPTCHA Enterprise (בלתי נראה) בצד השרת, honeypot, הגבלת קצב (פנייה אחת לדקה לכל כתובת מייל).

## 1. reCAPTCHA Enterprise (המפתח שנוצר ב-Google Cloud)

המפתח של האתר נוצר בפרויקט `shin-512818` (Google Cloud ← Security ← reCAPTCHA) והוא מסוג **Enterprise, Score based**. אין לו Secret key; האימות בצד השרת נעשה דרך ה-API של reCAPTCHA Enterprise.

1. **Site key** (ציבורי): `gcloud recaptcha keys list --project shin-512818` או בקונסולה (עמודת *ID*). זה **לא** ה-Secret key.
2. **Allowed domains** של המפתח: `womenparliament.org` (ו-`localhost` לבדיקות מקומיות).
3. יוצרים **API key** שמוגבל ל-reCAPTCHA Enterprise API בלבד (לשימוש הסקריפט):

```powershell
gcloud services api-keys create --project shin-512818 --display-name "contact-form-recaptcha" --api-target=service=recaptchaenterprise.googleapis.com
```

> אפשר גם מפתח classic (v3/v2 עם Secret): אז מגדירים רק `RECAPTCHA_SECRET` ב-Script properties.
## 2. פריסת הסקריפט (מחשבון parlament.nashim@gmail.com)

1. נכנסים ל-https://script.google.com עם `parlament.nashim@gmail.com` ← **New project**.
2. מדביקים את `Code.gs` במקום הקוד הקיים. אופציונלי: ב-Project Settings מסמנים *Show "appsscript.json" manifest file* ומדביקים את `appsscript.json`.
3. **Project Settings → Script properties** ומוסיפים:
   - `RECIPIENTS` = `a@example.com, b@example.com` (רשימה מופרדת בפסיקים, **אותה רשימה לשני האתרים**; אם ריק, ההודעות יגיעו לחשבון עצמו)
   - `RECAPTCHA_SITE_KEY` = ה-Site key (המפתח הציבורי)
   - `RECAPTCHA_API_KEY` = ה-API key מסעיף 1
4. בוחרים בפונקציה `authorize` ולוחצים **Run**, ומאשרים הרשאות (שליחת מייל + בקשות חיצוניות).
5. אופציונלי: מריצים `testSend` (פרלמנט נשים) או `testSendShin` (shin.org.il) ובודקים שהגיע מייל לנמענים ומייל אישור.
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
| `RECAPTCHA_SITE_KEY` | ה-Site key (ה-ID של המפתח, לא ה-API key) |

אחר כך דוחפים ל-`main` (או מריצים את ה-workflow ידנית) והאתר ייבנה ויפרס מחדש.

לבדיקה מקומית:

```powershell
$env:CONTACT_FORM_ENDPOINT = "https://script.google.com/macros/s/.../exec"
$env:RECAPTCHA_SITE_KEY = "..."
npm run build
```

## כמה אתרים עם סקריפט אחד

הסקריפט משרת את womenparliament.org ואת shin.org.il. האתר נקבע לפי ה-hostname ש-Google מאמתת בטוקן ה-reCAPTCHA (לא ניתן לזייף אותו), והוא בוחר ב-`SITES` בראש `Code.gs`: שם האתר וכתובתו במיילים (נושא, שם השולח, מייל האישור). רשימת הנמענים (`RECIPIENTS`) משותפת לשני האתרים.

להוספת אתר נוסף: מוסיפים אותו ל-`SITES`, מוסיפים את הדומיין למפתח ה-reCAPTCHA (`gcloud recaptcha keys update KEY --project shin-512818 --web '--domains=a.org,b.org'`, הרשימה מחליפה את הקיימת), ומפרסים גרסה חדשה של הסקריפט. טוקן מדומיין שאינו ב-`SITES` נדחה. בבדיקות מ-`localhost` נעשה שימוש באתר ברירת המחדל (`DEFAULT_SITE_ID`).
## מגבלות

- מכסת Gmail לחשבון רגיל: כ-100 נמענים ביום (כל פנייה = נמענים + אישור לפונה). בבדיקת המכסה: `MailApp.getRemainingDailyQuota()`.
- אין לשמור את `RECAPTCHA_API_KEY`/`RECAPTCHA_SECRET` או את רשימת הנמענים בקוד/ב-git.
