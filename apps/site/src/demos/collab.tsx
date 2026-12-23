import { type PresenceTransport, transportPresence } from "@muharrir/collab";
import {
  createContentEngine,
  createMemoryAuthority,
  type OtSync,
  openOtSync,
} from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useEffect, useMemo, useState } from "react";
import { type DemoProps, doc, p } from "./_content.ts";
import { pagePresence } from "./_server.ts";

type User = { readonly id: string; readonly name: string; readonly color: string };
type Room = { authority: ReturnType<typeof createMemoryAuthority>; presence: PresenceTransport };

function Writer({ user, room, lang, theme }: DemoProps & { user: User; room: Room }) {
  const [sync, setSync] = useState<OtSync>();
  useEffect(() => {
    let here = true;
    void openOtSync({ transport: room.authority, clientId: user.id, user }).then((opened) => {
      const presence = transportPresence({ transport: room.presence, user });
      if (here) setSync(Object.assign(opened, { presence }));
    });
    return () => {
      here = false;
    };
  }, [room, user]);
  return (
    <section aria-label={user.name}>
      <h3>{user.name}</h3>
      {sync ? (
        <Editor
          frame="none"
          blocks={false}
          toolbar={false}
          user={user}
          sync={sync}
          locale={lang}
          theme={theme}
        />
      ) : null}
    </section>
  );
}

export default function Collab(props: DemoProps) {
  const ar = props.lang === "ar";
  const room = useMemo<Room>(() => {
    const engine = createContentEngine({ preset: "blocks" });
    const start = doc(
      p(
        ar
          ? "اكتب في أي من الصفحتين، وستتبعك الأخرى."
          : "Type on either page. The other one follows.",
      ),
      p(ar ? "Each person sees where the other one is." : "يرى كل شخص مكان الآخر في النص."),
    );
    return {
      authority: createMemoryAuthority(engine.compiled.schema, engine.load(start).json),
      presence: pagePresence(),
    };
  }, [ar]);
  const users = useMemo<readonly User[]>(
    () => [
      { id: "sarah", name: ar ? "سارة" : "Sarah", color: "#1d49d6" },
      { id: "nora", name: ar ? "نورة" : "Nora", color: "#dc3319" },
    ],
    [ar],
  );
  return (
    <div className="demo-pair">
      {users.map((user) => (
        <Writer key={user.id} user={user} room={room} {...props} />
      ))}
    </div>
  );
}
