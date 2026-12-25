# מאה ביום באנדרואיד

האפליקציה בנויה כמעטפת Android נייטיב קלה (ללא תלות ב-Chrome / TWA) המציגה את המשחק במסך מלא עם מסך פתיחה נייטיב, מסך שגיאה בעברית כשאין חיבור לרשת, תמיכה בכפתור חזור, התאמת צבע שורת המצב והניווט למצב בהיר וכהה, וגשר `window.MeahAndroid` לרטט (`haptic`), שיתוף נייטיב (`share`), העתקה ללוח (`copyText`) ורענון מטמון מרחוק (`reload`).

## עדכון מרחוק ללא הורדת APK חדש

האפליקציה טוענת את המשחק ישירות מ-`https://meah-bayom.connection-lab-il.workers.dev/?android=1&native=1`. כל פריסה חדשה של האתר והשרת ל-Cloudflare מתעדכנת אוטומטית בלי להוריד קובץ APK חדש. לחיצה על "עדכון עכשיו" או "טעינה מחדש של המשחק" קוראת ל-`window.MeahAndroid.reload()`, מנקה את מטמון ה-WebView וטוענת את הגרסה החדשה ביותר.

בכל שחרור גרסת משחק יש לעדכן את השדה `version` בקובץ `src/game-version.json`.

## בניית גרסת התקנה נוספת

יש להגדיל את `versionCode` ולעדכן את `versionName` בקובץ `android/build.gradle`. יש לשמור על מזהה החבילה `il.meahbayom.game` ועל תיקיית החתימה המקומית `~/.config/meah-bayom/android` מחוץ למאגר כדי שגרסה חדשה תתעדכן ישירות על גבי התקנה קיימת.

```sh
cd android
export JAVA_HOME=/opt/homebrew/opt/openjdk@21
export ANDROID_HOME="$HOME/Library/Caches/meah-sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/gradle-8.11.1/bin:$PATH"
gradle --max-workers=3 assembleRelease
```

הגרסה הנוכחית: `1.0.2` (`versionCode: 3`, גודל: כ-36 KB). לפני הפצה לציבור מומלץ לבדוק על מכשיר אנדרואיד פיזי מסך פתיחה, שמירת התחברות, מעבר בין מצב בהיר וכהה, כפתור חזור, שיתוף, מצב אופליין ובדיקת עדכונים.
