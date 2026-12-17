const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  const browser = await chromium.launch();
  try {
    for (const colorScheme of ["light", "dark"]) {
      const page = await browser.newPage({
        colorScheme,
        viewport:
          colorScheme === "dark"
            ? { width: 1360, height: 800 }
            : { width: 850, height: 680 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/src/screenshots/main.tsx*", async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          "installPlatform(mock)",
          `
 const source = topology.modules.find(m=>m.id==="gmail");
 topology.modules.push({...source,id:"fold",label:"Fold",available:true,setup:null,contract:undefined});
 topology.modules.push({...source,id:"finance",label:"Finance",kind:"module",available:true,setup:null,contract:undefined});
 topology.edges.push({id:"fold-finance",kind:"invocation",from:"fold",to:"finance",operations:["invoke"],purpose:"Import",resource:null,instance_id:null});
 let linked=false;
 mock.browser={openExternal:async()=>{linked=true}};
 const request=mock.http.request.bind(mock.http);
 mock.http.request=async input=>{
 if(input.path.endsWith("/fold/status")){
 if(input.method==="DELETE")linked=false;
 return {connected:linked,last_success:"2026-12-17T08:12:00Z"};
 }
 if(input.path.endsWith("/fold/start"))return {url:"https://mcp.fold.money/oauth/authorize?state=test"};
 if(input.path.endsWith("/fold/refresh"))return {changed:2};
 return request(input);
 };
 installPlatform(mock)`,
        );
        await route.fulfill({ response, body });
      });
      await page.goto(url + "/screenshots.html?screen=setup");
      await page.locator('.react-flow__node[data-id="fold"]').click();
      const click = (name) =>
        page
          .getByRole("button", { name, exact: true })
          .click({ timeout: 5000 });
      await click("Connect Fold");
      await click("Sync now");
      await expect(page.getByText("2 transactions updated.")).toBeVisible();
      await click("Disconnect");
      await expect(
        page.getByRole("button", { name: "Connect Fold" }),
      ).toBeVisible();
      expect(errors).toEqual([]);
      await page.close();
    }
    console.log("PASS Fold connect, sync and disconnect");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
