import { useParams, useSearchParams } from "react-router-dom";
import InvitationFrame from "../components/InvitationFrame";

export default function PublicInvitation() {
  const { slug = "" } = useParams();
  const [sp] = useSearchParams();
  const to = sp.get("to") || undefined;
  return <InvitationFrame src={`/api/render/inv/${slug}`} title="Undangan" live={{ slug, guestToken: to }} className="fixed inset-0 h-full w-full border-0 bg-white" testId="public-invitation-frame" />;
}
