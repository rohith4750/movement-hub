import { Redirect } from "expo-router";

/** Manual "My slots / free time" was removed: Mon–Sat 6:00 AM – 9:00 PM is open by default (Sundays closed). */
export default function MySlotsRedirect() {
  return <Redirect href="/schedule" />;
}
