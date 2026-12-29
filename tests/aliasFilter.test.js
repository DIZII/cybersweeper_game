import assert from "node:assert/strict";
import test from "node:test";
import { isAliasAllowed } from "../src/game/aliasFilter.js";

test("ordinary aliases pass", () => {
  for (const name of [
    "Maxim", "Максим", "Neo", "Себастьян", "Небо", "Хлебушек", "Страхуй", "Команда А", "Мандарин", "Dickens",
    "Peacock", "Nazir", "Scunthorpe", "Boss_Hit", "Miss Hit", "Class 1", "Nigeria", "Рубль", "Оглобля", "Сукно",
    "Ребус", "Учебник", "Потреблять", "Херсон", "Херувим", "Їжак", "Grape", "xX_Zero_Xx", "R2D2", "猫", "Assassin",
    "Fukuoka", "Барсук", "Себе на уме", "Зебра", "Дебаты", "Погреб", "Глеб", "Ассорти", "Колебания", "Ebony", "Ebert", "Оскорблять", "Тебе", "Hebe"
  ]) {
    assert.equal(isAliasAllowed(name), true, name);
  }
});

test("profanity is caught, including common disguises", () => {
  for (const name of [
    "хуй", "ХуЙло", "х у й", "х.у.й", "х*й", "xyй", "хууууй", "пиzда пизда", "Пи3да пизд", "ебать", "заебал", "Ёбаный",
    "наебал", "долбоёб", "6лядь", "бля", "сука", "cyka", "suka", "мудак", "підор", "їбати", "fuck", "FuCk3r",
    "f.u.c.k", "f u c k", "fuuuck", "sh1t", "$hit", "b1tch", "n1gger", "big dick", "pidor", "blyat", "fuck1you", "a55", "съебал", "блять"
  ]) {
    assert.equal(isAliasAllowed(name), false, name);
  }
});
