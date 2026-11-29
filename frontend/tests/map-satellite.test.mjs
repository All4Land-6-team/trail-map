import assert from "node:assert/strict";
import { test } from "node:test";
import { installSatelliteLayer, mapTilerSatelliteTileUrl, removeSatelliteLayer, SATELLITE_LAYER, SATELLITE_SOURCE } from "../src/components/map/mapSatellite.ts";

test("MapTiler 위성 영상의 실제 타일셋 주소를 사용한다", () => {
  assert.equal(mapTilerSatelliteTileUrl("test key"), "https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=test%20key");
});

test("위성 영상은 코스 경로 아래에 한 번만 놓고 기본 지도로 복원할 수 있다", () => {
  const sources = new Map();
  const layers = [{ id: "background" }, { id: "enhanced-route-outline-0" },
    { id: "enhanced-route-line-0" }, { id: "discovery-course-lines" }];
  const map = {
    isStyleLoaded: () => true,
    getSource: id => sources.get(id),
    addSource: (id, source) => sources.set(id, source),
    removeSource: id => sources.delete(id),
    getLayer: id => layers.find(layer => layer.id === id),
    getStyle: () => ({ layers }),
    addLayer: (layer, before) => layers.splice(before ? layers.findIndex(item => item.id === before) : layers.length, 0, layer),
    removeLayer: id => layers.splice(layers.findIndex(layer => layer.id === id), 1),
  };

  installSatelliteLayer(map, "https://example.test/{z}/{x}/{y}.png", "영상 출처");
  installSatelliteLayer(map, "https://example.test/{z}/{x}/{y}.png", "영상 출처");
  assert.equal(layers.filter(layer => layer.id === SATELLITE_LAYER).length, 1);
  assert.deepEqual(layers.map(layer => layer.id), ["background", SATELLITE_LAYER,
    "enhanced-route-outline-0", "enhanced-route-line-0", "discovery-course-lines"]);
  assert.equal(sources.get(SATELLITE_SOURCE).attribution, "영상 출처");

  removeSatelliteLayer(map);
  assert.equal(sources.size, 0);
  assert.deepEqual(layers.map(layer => layer.id), ["background", "enhanced-route-outline-0",
    "enhanced-route-line-0", "discovery-course-lines"]);
});

test("지도 스타일 로드 전에는 위성 레이어를 추가하지 않는다", () => {
  const map = { isStyleLoaded: () => false };
  assert.doesNotThrow(() => installSatelliteLayer(map, "tiles", "출처"));
});
