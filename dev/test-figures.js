#!/usr/bin/env node
// 本筋の中の図とグラフが描けることを確かめる（Claudeは呼ばないので費用ゼロ）
//   1. ```mermaid が図になること
//   2. ```vega-lite が自前のデータでグラフになること（SQL結果がなくても描ける）
//   3. データのない spec はエラー文になり、画面を壊さないこと
//   4. ```plantuml が Mermaid に書き換わって図になり、元のコードを畳んで添えること
// 使い方: 別の端末で `npm run mock -- 4502 dev/fixtures/sample-figures.md` を動かしてから
//         node dev/test-figures.js
// 引数でURLを渡さなければ dev/.mock-url を読む。

'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const URL = process.argv[2] || fs.readFileSync(path.join(__dirname, '.mock-url'), 'utf8').trim();

let failed = 0;
const ok = (name, cond, detail) => {
  console.log(`${cond ? '  OK  ' : '  NG  '} ${name}${cond || !detail ? '' : `\n        ${detail}`}`);
  if (!cond) failed++;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(URL);
  await page.waitForSelector('#main-body h1');
  await page.waitForTimeout(2500);

  const found = await page.evaluate(() => ({
    diagrams: document.querySelectorAll('#main-body .diagram-box svg').length,
    charts: document.querySelectorAll('#main-body .chart-box svg').length,
    chartMarks: document.querySelectorAll('#main-body .chart-box svg path, #main-body .chart-box svg line').length,
    leftoverCode: document.querySelectorAll('#main-body pre > code.language-mermaid, #main-body pre > code.language-vega-lite, #main-body pre > code.language-plantuml').length,
    plantuml: [...document.querySelectorAll('#main-body .diagram-src')].map((d) => ({
      svg: !!d.parentElement.querySelector('svg'),
      failed: /描けませんでした/.test(d.parentElement.textContent),
      text: d.parentElement.querySelector('svg') ? d.parentElement.querySelector('svg').textContent : '',
      source: /@startuml/.test(d.querySelector('pre').textContent),
    })),
  }));
  ok('mermaid が図になっている', found.diagrams >= 1, JSON.stringify(found));
  ok('vega-lite がグラフになっている', found.charts >= 1, JSON.stringify(found));
  ok('グラフに中身が描かれている', found.chartMarks > 5, `marks=${found.chartMarks}`);
  ok('コードブロックのまま残っていない', found.leftoverCode === 0, `残り=${found.leftoverCode}`);
  const pu = found.plantuml;
  ok('PlantUML の3つ（シーケンス・クラス・アクティビティ）が図になっている', pu.length === 3 && pu.every((x) => x.svg && !x.failed), JSON.stringify(pu.map((x) => ({ svg: x.svg, failed: x.failed }))));
  ok('PlantUML の元のコードを添えている', pu.every((x) => x.source));
  ok('シーケンス図の注記と分岐が残っている', pu[0] && /祝日は平常日に含めない/.test(pu[0].text) && /イベントの日/.test(pu[0].text), pu[0] && pu[0].text.slice(0, 200));
  ok('クラス図の型の括弧が属性に残り、メソッドの説明が注記になっている', pu[1] && /decimal（10,0）/.test(pu[1].text) && /for_month\(month\)：月の日次売上を返す/.test(pu[1].text), pu[1] && pu[1].text.slice(0, 300));
  ok('アクティビティ図の分岐の言葉とレーンが残っている', pu[2] && /はい/.test(pu[2].text) && /いいえ/.test(pu[2].text) && /本部/.test(pu[2].text), pu[2] && pu[2].text.slice(0, 200));

  // 書き換えられない PlantUML は null を返す（呼び出し側はコードのまま残す）
  const unsupported = await page.evaluate(() => plantumlToMermaid('@startuml\nA -> B : x\nfork\n@enduml'));
  ok('書き換えられない書き方は図にしない', unsupported === null, String(unsupported));

  // データのない spec を流し込んでも、画面が壊れないこと
  const graceful = await page.evaluate(() => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    renderChart(box, JSON.stringify({ mark: 'bar' }), null);
    return box.textContent;
  });
  ok('データのないグラフは文言で知らせる', /データがありません/.test(graceful), graceful);

  ok('ページのエラーが出ていない', errors.length === 0, errors.join(' / '));

  await page.screenshot({ path: path.join(__dirname, 'shots', 'figures.png'), fullPage: false });
  await browser.close();
  console.log(failed ? `\n${failed}件 失敗しました\n` : '\nすべて通りました\n');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
