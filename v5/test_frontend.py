"""Teste de interface com API simulada, não substitui testes de RLS no Supabase real."""
import json
import os
import tempfile
import threading
from copy import deepcopy
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from functools import partial

root=Path(__file__).resolve().parent
if not (root/'operacional').exists(): root=root.parent
state={"state":{"bb":[],"gec":[],"sources":{"bb":"Aguardando importação","gec":"Aguardando importação"}},"goals":[],"revision":0,"version":0,"updated_at":None,"updated_by":None}
roles={"admin":"admin","assist":"assistente","viewer":"visualizador"}
def api(route):
    req=route.request
    hdr={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"}
    def reply(value,status=200):
        route.fulfill(status=status,headers=hdr,content_type="application/json",body=json.dumps(value))
    if req.method=="OPTIONS": return reply({})
    body=req.post_data_json or {}
    if "/auth/v1/token" in req.url:
        user=body.get("email","").split("@")[0]
        if user not in roles or body.get("password")!="teste123": return reply({},401)
        return reply({"access_token":user,"refresh_token":"test-"+user,"expires_in":3600,"user":{"email":body["email"]}})
    if "/auth/v1/logout" in req.url:return reply({})
    user=req.headers.get("authorization","").removeprefix("Bearer ")
    role=roles.get(user)
    if not role:return reply({"code":"42501"},403)
    if req.url.endswith("/painel_version"):return reply({"version":state["version"],"role":role})
    if req.url.endswith("/painel_import"):
        if role=="visualizador":return reply({"code":"42501"},403)
        if body["p_revision"]!=state["revision"]:return reply({"code":"40001"},409)
        state.update(state=body["p_state"],version=state["version"]+1,revision=state["revision"]+1,updated_at="2026-12-23T12:00:00Z",updated_by="ficticio")
    if req.url.endswith("/painel_goals"):
        if role!="admin":return reply({"code":"42501"},403)
        state.update(goals=body["p_goals"],version=state["version"]+1)
    return reply({**deepcopy(state),"role":role})
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f"http://127.0.0.1:{server.server_port}/operacional/"
errors=[]
try:
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        bb=Path(tmp)/"bb.csv";gec=Path(tmp)/"gec.csv"
        bb.write_text("NPJ;Lote;Situação do Processo;Natureza;Matéria;Polo do BB;Valor da Causa Atualizado\n90001;Demo;Ativo;Civil;Matéria Demo;Ativo;1000\n90002;Demo;Ativo;Civil;Matéria Demo;Ativo;2000\n",encoding="utf-8")
        gec.write_text("FATURA;ULT_ACION;PESQUISA_ACIONAMENTO;DT_ACION;HR_ACION;OPER_ACION\n90001000;VALIDAÇÃO DE MINUTA;;2026-11-20;10:00;Demo A\n90002000;ENVIO DE EMAIL;;2026-11-21;10:00;Demo B\n",encoding="utf-8")
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
        blank=browser.new_page();blank.goto(url)
        assert blank.locator("#loginButton").is_disabled() and not blank.locator("#operationalShell").is_visible()
        blank.close()
        def login(user):
            page=browser.new_page()
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.on("dialog",lambda d:d.accept())
            page.add_init_script("const realSetInterval=window.setInterval;window.setInterval=(fn,ms,...a)=>realSetInterval(fn,ms===30000?250:ms,...a)")
            page.route("**/operacional/config.js",lambda r:r.fulfill(content_type="text/javascript",body='window.PAINEL_CONFIG={url:"https://mock.supabase.co",publishableKey:"sb_publishable_fake"};'))
            page.route("https://mock.supabase.co/**",api)
            page.goto(url)
            page.locator("#email").fill(user+"@example.invalid")
            page.locator("#password").fill("teste123")
            page.locator("#loginButton").click()
            page.wait_for_selector("#operationalShell")
            return page
        a=login("assist");v=login("viewer");ad=login("admin")
        assert not v.locator("#importShortcut").is_visible()
        assert a.locator("#importShortcut").is_visible()
        a.locator("#importShortcut").click()
        a.locator("#files").set_input_files([str(bb),str(gec)])
        a.locator("#doImport").click()
        a.wait_for_function("document.querySelector('#importStatus').textContent.includes('Atualização publicada')")
        v.wait_for_function("document.querySelector('#scope').textContent.includes('2 de 2')")
        ad.wait_for_function("document.querySelector('#scope').textContent.includes('2 de 2')")
        ad.get_by_role("button",name="Performance & metas").click()
        ad.locator("#goalName").select_option("Demo")
        ad.locator("#goalMetric").select_option("cpc")
        ad.locator("#goalTarget").fill("2")
        ad.locator("#goalForm button").click()
        ad.wait_for_function("document.querySelector('#goalStatus').textContent.includes('Metas atualizadas')")
        assert "50,0%" in ad.locator("#goalTable").inner_text()
        v.get_by_role("button",name="Performance & metas").click()
        v.wait_for_function("document.querySelector('#goalTable').textContent.includes('50,0%')")
        assert not v.locator("#goalEditor").is_visible()
        a.locator("#logout").click();a.wait_for_selector("#loginScreen")
        assert not a.locator("#operationalShell").is_visible()
        assert not errors,errors
        browser.close()
    print("OK — configuração vazia protegida, login, importação, sincronização, metas e logout; API simulada.")
finally:
    server.shutdown()
    server.server_close()
