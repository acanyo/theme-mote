import { test } from "node:test";
import assert from "node:assert/strict";
import { canAccessConsole, currentAccount } from "../src/scripts/account.ts";
import {
  getMomentPublishGroup,
  uploadMomentAttachment,
} from "../src/scripts/moment-api.ts";

const uc = "/apis/uc.api.halo.run/v1alpha1/users/-";
const blocked = "rbac.authorization.halo.run/disallow-access-console";
const guest = {
  metadata: {
    name: "guest",
    annotations: {
      [blocked]: "true",
      "rbac.authorization.halo.run/ui-permissions": '["uc:posts:view"]',
    },
  },
};

test("Console link follows UC role restrictions and super-role precedence", () => {
  assert.equal(canAccessConsole({ roles: [guest] }), false);
  assert.equal(canAccessConsole({ roles: [] }), false);
  assert.equal(canAccessConsole({}), false);
  assert.equal(
    canAccessConsole({ roles: [guest, { metadata: { name: "editor" } }] }),
    true,
  );
  assert.equal(
    canAccessConsole({
      roles: [
        guest,
        {
          metadata: { name: "super-role", annotations: { [blocked]: "true" } },
        },
      ],
    }),
    true,
  );
});

test("anonymous UC response keeps the local visitor identity", async (t) => {
  const user = { metadata: { name: "anonymousUser" } };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, uc);
    assert.equal(options.cache, "no-store");
    return Response.json({ user, roles: [guest] });
  });
  assert.equal(await currentAccount(), null);
  user.metadata.name = "member";
  assert.deepEqual(await currentAccount(), { user, roles: [guest] });
});

test("moment creation uses UC permissions for both publishing groups", async (t) => {
  const rules = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, uc + "/permissions");
    return Response.json({ permissions: [{ rules }] });
  });
  const { signal } = new AbortController();
  assert.equal(await getMomentPublishGroup(signal), undefined);
  rules.push({
    apiGroups: ["uc.api.moment.halo.run"],
    resources: ["moments"],
    verbs: ["create"],
  });
  assert.equal(await getMomentPublishGroup(signal), "uc.api.moment.halo.run");
  rules.push({ apiGroups: ["*"], resources: ["*"], verbs: ["*"] });
  assert.equal(
    await getMomentPublishGroup(signal),
    "console.api.moment.halo.run",
  );
});

test("expired sessions show the guest menu, while UC errors remain visible to the caller", async (t) => {
  let status = 401;
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status }),
  );
  assert.equal(await currentAccount(), null);
  status = 403;
  assert.equal(await currentAccount(), null);
  status = 500;
  await assert.rejects(currentAccount(), /HTTP 500/);
});

test("moment uploads use server-configured storage with a permission fallback", async (t) => {
  const { signal } = new AbortController();
  const file = new File(["test"], "image.png", { type: "image/png" });
  const routes = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    routes.push(url);
    assert.equal(options.method, "POST");
    assert.deepEqual([...options.body.keys()], ["file"]);
    if (routes.length === 1) return new Response(null, { status: 403 });
    return Response.json({ status: { permalink: "/upload/image.png" } });
  });
  const image = await uploadMomentAttachment(
    "console.api.moment.halo.run",
    file,
    signal,
  );
  assert.deepEqual(routes, [
    "/apis/console.api.storage.halo.run/v1alpha1/attachments/-/upload",
    "/apis/uc.api.storage.halo.run/v1alpha1/attachments/-/upload",
  ]);
  assert.equal(image.url, "/upload/image.png");
  assert.equal(image.type, "PHOTO");
});
