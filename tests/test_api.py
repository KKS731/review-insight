"""接口测试：python -m pytest -q"""
import io
import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.app.main import app

DS = "ice-makers"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def cleanup(client):
    created = []
    yield created
    for ds_id in created:
        client.delete(f"/api/datasets/{ds_id}")


# ------------------------------------------------------------------ 示例数据
def test_health(client):
    r = client.get("/api/health").json()
    assert r["ok"] and r["model"] and r["datasets"] >= 1


def test_sample_info(client):
    info = client.get(f"/api/datasets/{DS}").json()
    assert info["reviews"] > 20000
    assert [p["short_name"] for p in info["products"]][:3] == ["AGLUCKY", "GE Profile Opal", "EUHOMY"]
    assert len(info["lexicon"]["aspects"]) == 12


def test_overview(client):
    o = client.get(f"/api/datasets/{DS}/overview").json()
    assert abs(sum(o["sentiment_share"].values()) - 1) < 1e-3
    assert sum(o["rating_distribution"].values()) == o["reviews"]
    assert o["model_agreement"] > 0.9


def test_products_and_compare(client):
    ps = client.get(f"/api/datasets/{DS}/products").json()
    best = min(ps, key=lambda p: p["sentiment_share"]["neg"])
    assert best["short_name"] == "EUHOMY"
    cmp = client.get(f"/api/datasets/{DS}/compare").json()
    assert len(cmp["rows"]) == 6
    assert cmp["best_worst"]["durability"]["most_complaints"] == "B07YF9SGBW"


def test_aspects(client):
    a = {x["id"]: x for x in client.get(f"/api/datasets/{DS}/aspects").json()}
    assert a["durability"]["net"] < 0 < a["speed"]["net"]
    assert a["durability"]["top_terms_neg"][0]["term"] == "stop work"


def test_aspect_examples_highlight(client):
    ex = client.get(f"/api/datasets/{DS}/aspects/leak/examples?limit=3").json()
    assert ex["examples"]
    for e in ex["examples"]:
        s, (a, b) = e["sentence"], e["highlights"][0]
        assert "leak" in s[a:b].lower() or "drip" in s[a:b].lower() or "water" in s[a:b].lower() or s[a:b]


def test_keyness(client):
    k = client.get(f"/api/datasets/{DS}/keyness?top=30").json()
    terms = [t["term"] for t in k["terms"]]
    assert "stop work" in terms and "warranty" in terms
    assert all(t["ll"] >= 10.83 for t in k["terms"])
    kp = client.get(f"/api/datasets/{DS}/keyness?target=pos&reference=neg&top=30").json()
    assert "easy" in [t["term"] for t in kp["terms"]]


def test_trend(client):
    t = client.get(f"/api/datasets/{DS}/trend?aspect=durability").json()
    assert t["points"] and "aspect_complaint_rate" in t["points"][0]


def test_kwic_and_reviews(client):
    kw = client.get(f"/api/datasets/{DS}/kwic?term=stopped working&limit=5").json()
    assert kw["total_hits"] > 500 and len(kw["lines"]) == 5
    assert kw["lines"][0]["match"].lower().startswith("stopped working")
    rv = client.get(f"/api/datasets/{DS}/reviews?aspect=noise&label=neg&limit=3").json()
    assert rv["total"] > 0 and all("noise" in i["aspects"] for i in rv["items"])
    mm = client.get(f"/api/datasets/{DS}/reviews?mismatch=true&limit=1").json()
    assert mm["total"] > 0
    d = client.get(f"/api/datasets/{DS}/reviews/{rv['items'][0]['rid']}").json()
    assert d["explanation"] is not None


def test_errors(client):
    assert client.get("/api/datasets/nope/overview").status_code == 404
    assert client.get(f"/api/datasets/{DS}/overview?product=nope").status_code == 404
    assert client.get(f"/api/datasets/{DS}/aspects/nope/examples").status_code == 404
    assert client.delete(f"/api/datasets/{DS}").status_code == 403


def test_classify(client):
    r = client.post("/api/classify", json={"texts": ["Stopped working after two months.",
                                                     "Makes ice super fast and it is quiet!"]}).json()
    assert [i["label"] for i in r["items"]] == ["neg", "pos"]


# ------------------------------------------------------------------ 上传
AMAZON_CSV = """Product Name,Review Title,Review Content,Rating,Review Date,Helpful,Verified
Model X,Broke fast,"Stopped working after 3 weeks, warranty claim ignored.",1.0 out of 5 stars,"Reviewed in the United States on March 3, 2023",12 people found this helpful,Verified Purchase
Model X,Love it,"So quiet and makes ice fast. Perfect size for my counter.",5.0 out of 5 stars,"Reviewed in the United States on April 9, 2023",One person found this helpful,Verified Purchase
Model Y,Meh,"It is okay, a bit loud but works.",3.0 out of 5 stars,"Reviewed in the United States on May 1, 2023",,
Model Y,Leaks,"Leaking water all over the counter after a month. Returned it.",2.0 out of 5 stars,"Reviewed in the United States on June 2, 2023",,
"""


def test_upload_amazon_style_csv(client, cleanup):
    r = client.post("/api/datasets", files={"file": ("reviews.csv", AMAZON_CSV.encode(), "text/csv")},
                    data={"lexicon": "ice_maker"})
    assert r.status_code == 200, r.text
    info = r.json()
    cleanup.append(info["id"])
    assert info["reviews"] == 4 and len(info["products"]) == 2
    assert info["mapping"]["text"] == "Review Content" and info["mapping"]["rating"] == "Rating"
    assert info["date_range"] == ["2023-03-03", "2023-06-02"]
    o = client.get(f"/api/datasets/{info['id']}/overview").json()
    assert o["rating_distribution"] == {"1": 1, "2": 1, "3": 1, "4": 0, "5": 1}
    rv = client.get(f"/api/datasets/{info['id']}/reviews?sort=helpful&limit=1").json()
    assert rv["items"][0]["helpful_votes"] == 12 and rv["items"][0]["verified_purchase"]


def test_upload_excel_without_rating(client, cleanup):
    df = pd.DataFrame({"评论内容": ["Terrible, it broke in a week and support never answered.",
                                "Great machine, fast and quiet, highly recommend."]})
    buf = io.BytesIO()
    df.to_excel(buf, index=False)
    r = client.post("/api/datasets", files={"file": ("评论.xlsx", buf.getvalue(), "application/octet-stream")})
    assert r.status_code == 200, r.text
    info = r.json()
    cleanup.append(info["id"])
    assert any("没有星级" in n for n in info["notes"])
    o = client.get(f"/api/datasets/{info['id']}/overview").json()
    assert o["label_source"] == "model" and o["sentiment"]["neg"] == 1 and o["sentiment"]["pos"] == 1


def test_upload_manual_mapping_and_errors(client, cleanup):
    csv = "a,b\nhello,1\n"
    r = client.post("/api/datasets", files={"file": ("x.csv", csv.encode(), "text/csv")})
    assert r.status_code == 400
    csv = "id,stuff,score\n1,This thing stopped working after two days. Junk.,1\n2,Works great and very quiet.,5\n"
    r = client.post("/api/datasets", files={"file": ("x.csv", csv.encode(), "text/csv")},
                    data={"mapping": json.dumps({"text": "stuff", "rating": "score"})})
    assert r.status_code == 200, r.text
    cleanup.append(r.json()["id"])
    r = client.post("/api/datasets", files={"file": ("x.csv", csv.encode(), "text/csv")},
                    data={"mapping": json.dumps({"text": "missing"})})
    assert r.status_code == 400


def test_upload_stream_progress(client, cleanup):
    events = []
    with client.stream("POST", "/api/datasets/stream",
                       files={"file": ("reviews.csv", AMAZON_CSV.encode(), "text/csv")},
                       data={"lexicon": "ice_maker"}) as r:
        assert r.status_code == 200
        for line in r.iter_lines():
            if line:
                events.append(json.loads(line))
    stages = [(e["stage"], e["status"]) for e in events]
    assert stages[0] == ("parse", "done") and stages[-1][0] == "done"
    assert ("sentiment", "done") in stages and ("aspects", "done") in stages
    info = events[-1]["dataset"]
    cleanup.append(info["id"])
    assert info["reviews"] == 4


def test_report_stream_uses_bundled_text(client):
    with client.stream("GET", f"/api/datasets/{DS}/report") as r:
        assert r.status_code == 200
        text = "".join(r.iter_text())
    assert text.startswith("# ") and "## 各款结论" in text


def test_preview(client):
    r = client.post("/api/datasets/preview", files={"file": ("reviews.csv", AMAZON_CSV.encode(), "text/csv")})
    assert r.status_code == 200
    assert r.json()["rows"] == 4 and r.json()["preview"][0]["rating"] == 1.0
