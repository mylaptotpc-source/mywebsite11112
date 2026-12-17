export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/news") {
      if (request.method === "GET") return getNews(env);
      if (request.method === "POST") return addNews(request, env);
      return Response.json({ error: "روش درخواست پشتیبانی نمی‌شود." }, {
        status: 405,
        headers: { Allow: "GET, POST" }
      });
    }

    if (url.pathname === "/api/comments") {
      if (request.method === "GET") return getComments(env);
      if (request.method === "POST") return addComment(request, env);
      return Response.json({ error: "روش درخواست پشتیبانی نمی‌شود." }, {
        status: 405,
        headers: { Allow: "GET, POST" }
      });
    }
    if (url.pathname === "/api/reviews/stats") {
      if (request.method === "GET") return getReviewStats(env);
      return Response.json({ error: "روش درخواست پشتیبانی نمی‌شود." }, {
        status: 405,
        headers: { Allow: "GET" }
      });
    }

    if (url.pathname === "/api/reviews") {
      if (request.method === "GET") return getReviews(request, env);
      if (request.method === "POST") return addReview(request, env);
      return Response.json({ error: "روش درخواست پشتیبانی نمی‌شود." }, {
        status: 405,
        headers: { Allow: "GET, POST" }
      });
    }

    // Serve the existing site files for all non-API routes.
    return env.ASSETS.fetch(request);
  }
};


async function getNews(env) {
  try {
    const result = await env.DB.prepare(
      `SELECT id, title, body, image, created_at
       FROM news
       ORDER BY id DESC
       LIMIT 50`
    ).all();

    const news = (result.results || []).map(row => ({
      id: row.id,
      title: row.title,
      body: row.body,
      image: row.image || "",
      date: row.created_at
        ? new Date(String(row.created_at).replace(" ", "T") + (String(row.created_at).endsWith("Z") ? "" : "Z")).toLocaleDateString("fa-IR")
        : ""
    }));

    return Response.json({ news }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return Response.json({ error: "خطا در خواندن اخبار. جدول news را در پایگاه داده بساز." }, { status: 500 });
  }
}

async function addNews(request, env) {
  try {
    const raw = await request.text();
    // برای سازگاری با محدودیت اندازه هر ردیف D1، عکس حداکثر ۱ مگابایت است.
    if (raw.length > 1_500_000) {
      return Response.json({ error: "درخواست خیلی بزرگ است؛ حجم عکس باید حداکثر ۱ مگابایت باشد." }, { status: 413 });
    }

    const body = JSON.parse(raw);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const text = typeof body.body === "string" ? body.body.trim() : "";
    const image = typeof body.image === "string" ? body.image : "";
    const code = typeof body.code === "string" ? body.code : "";

    if (!env.NEWS_CODE) {
      return Response.json({ error: "کد انتشار در تنظیمات سرور (NEWS_CODE) تنظیم نشده است." }, { status: 500 });
    }
    if (code !== env.NEWS_CODE) {
      return Response.json({ error: "کد انتشار اشتباه است." }, { status: 403 });
    }
    if (!title || title.length > 80 || !text || text.length > 600) {
      return Response.json({ error: "عنوان یا متن خبر نامعتبر است." }, { status: 400 });
    }
    if (image && (!/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 1_400_000)) {
      return Response.json({ error: "عکس نامعتبر است یا حجم آن بیش از حد مجاز است." }, { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO news (title, body, image) VALUES (?, ?, ?)"
    ).bind(title, text, image).run();

    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json({ error: "انتشار خبر انجام نشد. تنظیمات پایگاه داده را بررسی کن." }, { status: 400 });
  }
}

async function getComments(env) {
  try {
    const result = await env.DB.prepare(
      `SELECT id, name, text, created_at
       FROM comments
       ORDER BY id DESC
       LIMIT 100`
    ).all();

    const comments = (result.results || []).map(row => ({
      id: row.id,
      name: row.name,
      text: row.text,
      date: new Date(`${row.created_at.replace(" ", "T")}Z`).toLocaleDateString("fa-IR")
    }));

    return Response.json({ comments }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return Response.json({ error: "خطا در خواندن دیدگاه‌ها." }, { status: 500 });
  }
}

async function addComment(request, env) {
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 4096) {
      return Response.json({ error: "درخواست بیش از حد بزرگ است." }, { status: 413 });
    }

    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!name || name.length > 24 || !text || text.length > 500) {
      return Response.json({ error: "نام باید حداکثر ۲۴ و دیدگاه حداکثر ۵۰۰ نویسه باشد." }, { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO comments (name, text) VALUES (?, ?)"
    ).bind(name, text).run();

    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json({ error: "ثبت دیدگاه انجام نشد. دوباره تلاش کن." }, { status: 400 });
  }
}
async function getReviewStats(env) {
  try {
    const result = await env.DB.prepare("SELECT game, ROUND(AVG(rating), 1) as avg, COUNT(*) as count FROM game_reviews GROUP BY game").all();
    const stats = {};
    for (const row of (result.results || [])) {
      stats[row.game] = { avg: Number(row.avg), count: row.count };
    }
    return Response.json({ stats }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return Response.json({ error: "خطا در خواندن آمار." }, { status: 500 });
  }
}

async function getReviews(request, env) {
  try {
    const url = new URL(request.url);
    const game = url.searchParams.get("game") || "";
    const result = await env.DB.prepare("SELECT name, text, rating, created_at as date FROM game_reviews WHERE game = ? ORDER BY id DESC LIMIT 50").bind(game).all();
    const reviews = (result.results || []).map((row) => ({
      name: row.name,
      text: row.text,
      rating: row.rating,
      date: new Date((row.date || "").replace(" ", "T") + "Z").toLocaleDateString("fa-IR")
    }));
    return Response.json({ reviews }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return Response.json({ error: "خطا در خواندن نظرات." }, { status: 500 });
  }
}

async function addReview(request, env) {
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 4096) {
      return Response.json({ error: "درخواست بیش از حد بزرگ است." }, { status: 413 });
    }

    const body = await request.json();
    const game = typeof body.game === "string" ? body.game.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const rating = Number(body.rating);

    if (!game || game.length > 80 || !name || name.length > 24 || !text || text.length > 400 || !(rating >= 1 && rating <= 5)) {
      return Response.json({ error: "داده نامعتبر است." }, { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO game_reviews (game, name, text, rating) VALUES (?, ?, ?, ?)"
    ).bind(game, name, text, rating).run();

    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json({ error: "ثبت نظر انجام نشد. دوباره تلاش کن." }, { status: 400 });
  }
}