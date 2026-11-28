import { ActivityLog } from "@/components/activity/activity-log";
import { getCurrentAppContext } from "@/lib/app-context";
import { listWorkspaceActivity } from "@/modules/activity/read-model";

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif"
};

export default async function ActivityPage() {
  const appContext = await getCurrentAppContext();
  const activity = await listWorkspaceActivity(appContext);

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 md:px-6">
      <header className="mb-5 min-w-0">
        <h1
          className="text-pretty text-[26px] font-medium leading-tight tracking-[-0.01em] text-[#172033]"
          style={serif}
        >
          Activity
        </h1>
        <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
          A history of meaningful activity across Two of Swords — who did what, when,
          and for which business.
        </p>
      </header>

      <ActivityLog
        asOf={activity.asOf}
        isTruncated={activity.isTruncated}
        items={activity.rows}
      />
    </div>
  );
}
