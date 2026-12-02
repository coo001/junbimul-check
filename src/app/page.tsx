import { koreaToday } from "../lib/bag";
import Workspace from "./workspace";

export const dynamic = "force-dynamic";

export default function Page() {
  return <Workspace live={Boolean(process.env.GEMINI_API_KEY?.trim())} today={koreaToday()} />;
}
