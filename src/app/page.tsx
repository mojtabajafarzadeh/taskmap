import TaskManager from "@/components/TaskManager";
import { isTelegramMode } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <TaskManager
      telegramMode={isTelegramMode()}
      botUsername={process.env.TELEGRAM_BOT_USERNAME?.trim() || null}
    />
  );
}
