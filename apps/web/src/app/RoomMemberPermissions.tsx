import { useState } from "react";
import {
  MANAGED_MEMBER_PERMISSIONS, type ManagedMemberPermission, type MemberPlaybackAccess,
} from "@cineroom/shared-types";

const labels = {
  canPlay: "Play",
  canPause: "Pause",
  canSeek: "Seek and skip",
  canChangeSpeed: "Change playback speed",
} satisfies Record<ManagedMemberPermission, string>;

export interface RoomMemberPermissionsProps {
  members: MemberPlaybackAccess[];
  onChange: (userId: string, permission: ManagedMemberPermission, allowed: boolean) => void;
}

export function RoomMemberPermissions({ members, onChange }: RoomMemberPermissionsProps) {
  const [selected, setSelected] = useState("");
  const member = members.find(({ userId }) => userId === selected) ?? members[0];

  return (
    <section className="room-stage__permissions" aria-labelledby="room-playback-permissions">
      <h3 id="room-playback-permissions">Admin settings</h3>
      {!member ? <p>Member playback permissions will appear here when someone joins.</p> : (
        <>
          <label className="room-stage__field">
            Member
            <select value={member.userId} onChange={(event) => setSelected(event.target.value)}>
              {members.map(({ userId, displayName }) => <option key={userId} value={userId}>{displayName}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Shared playback permissions</legend>
            {MANAGED_MEMBER_PERMISSIONS.map((permission) => (
              <label className="room-stage__checkbox" key={permission}>
                <input type="checkbox" checked={member.permissions[permission] === true}
                  onChange={(event) => onChange(member.userId, permission, event.target.checked)} />
                {labels[permission]}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </section>
  );
}
