import { redirect } from "next/navigation";
import { logout } from "@/app/actions/account";
import { Submit } from "@/components/ui/submit";
import { getContext } from "@/lib/session";
export default async function Page() {
  const c = await getContext();
  if (!c) redirect("/login");
  if (!c.suspended) redirect("/home");
  return (
    <>
      <h1 className="text-navy text-2xl font-extrabold">This account is paused</h1>
      <p className="text-muted mt-2 mb-5">
        Your records have not been deleted. Contact BizMind support to find out why and get access back.
      </p>
      <form action={logout}>
        <Submit variant="outline">Sign out</Submit>
      </form>
    </>
  );
}
