import unittest
from unittest.mock import patch

from backend import characters


def record(identifier=6536, name="はたけカカシ", **fields):
    return {
        "id": identifier, "name": name,
        "images": {"medium": f"https://lain.bgm.tv/r/400/pic/crt/l/ab/cd/{identifier}_portrait.jpg"},
        **fields,
    }


class CharacterLookupTests(unittest.TestCase):
    def test_private_or_invalid_query_does_not_reach_provider(self):
        with patch.object(characters.catalog, "public_json") as upstream:
            for query in (
                "", "角" * 49, "role@example.invalid", "角色 100-200-3000",
                "角色 北纬 22.5", "角色 50 27", "示例路 123号", "example.com",
                "公开\n角色", "角Ｃｏｏｋｉｅ token", "角色 API key",
                "《原神》邮件@example.invalid", "角色 密码", "虚构测试小区", "角色.ＰＤＦ",
            ):
                with self.subTest(query=query), self.assertRaises(characters.InvalidInput):
                    characters.search(query)
            upstream.assert_not_called()

    def test_local_lookup_checks_titles_names_and_script_aliases_without_a_provider(self):
        with patch.object(characters.catalog, "public_json", side_effect=AssertionError("online")):
            for value, expected in (("《时光代理人》程小時", 98249), ("萧炎 斗破苍穹", 99637),
                                    ("鬼灭之刃義勇", 57309), ("旗木カカシ", 6536), ("罗小黑战记哪吒", 180020)):
                with self.subTest(value=value):
                    result = characters.search(value, local_only=True)
                    self.assertTrue(result["localOnly"])
                    self.assertEqual([row["id"] for row in result["items"]], [expected])
            self.assertFalse(characters.search("时光代理人 萧炎", local_only=True)["items"])
            self.assertEqual({row["subjects"][0]["title"] for row in characters.search("哪吒", local_only=True)["items"]},
                             {"罗小黑战记", "哪吒之魔童闹海"})

    def test_whole_work_cast_including_second_portrait_sheet(self):
        cast = characters.search("原神", local_only=True)["items"]
        self.assertGreater(len(cast), 8)
        self.assertTrue(all(row["subjects"][0]["title"] == "原神" for row in cast))
        first = characters.search("无限", local_only=True)["items"][0]["portraitTile"]
        second = characters.search("黄前久美子", local_only=True)["items"][0]["portraitTile"]
        self.assertNotEqual(first["file"], second["file"])
        self.assertLess(second["index"], second["rows"] * second["columns"])
        self.assertFalse(characters._portraits([{"file": "../avatar.webp", "rows": 1, "columns": 1, "count": 1}], 1))

    def test_reference_names_and_cast_lists_are_searchable(self):
        people, _ = characters._library()
        by_title = {}
        for key, person in people.items():
            by_title.setdefault(person["subjects"][0]["title"], set()).add(key)
            for name in {person["name"], person["original"]}:
                with self.subTest(name=name):
                    matches = characters.search(name, local_only=True)["items"]
                    self.assertIn(key, {row["id"] for row in matches})
        for title, expected in by_title.items():
            with self.subTest(title=title):
                cast = characters.search(title, local_only=True)["items"]
                self.assertEqual(expected, {row["id"] for row in cast})

    def test_connection_failure_uses_only_the_verified_reference(self):
        with patch.object(characters.catalog, "public_json", side_effect=ValueError("offline")):
            result = characters.search("蕭炎")
            self.assertTrue(result["localOnly"] and result["stale"])
            entry = characters.detail(result["items"][0]["id"])
            self.assertTrue(entry["localOnly"])
            self.assertEqual(entry["item"]["subjects"][0]["title"], "斗破苍穹")
            self.assertIsNone(entry["item"]["birthday"])
            self.assertFalse(entry["item"]["summary"])
            with self.assertRaises(ValueError):
                characters.search("查无此角色示例")
            with self.assertRaises(ValueError):
                characters.detail(999999999)

    def test_merged_results_keep_distinct_characters_and_prefer_online_metadata(self):
        rows = [record(170357, "哪吒", summary="测试简介"), record(999999, "哪吒")]
        with patch.object(characters.catalog, "public_json", return_value=({"data": rows}, "stamp", False)):
            result = characters.search("哪吒")
        self.assertFalse(result["localOnly"])
        self.assertCountEqual([row["id"] for row in result["items"]], [180020, 170357, 999999])
        item = next(row for row in result["items"] if row["id"] == 170357)
        self.assertEqual(item["summary"], "测试简介")
        self.assertEqual(item["subjects"][0]["title"], "哪吒之魔童闹海")
        self.assertIn("portraitTile", item)
        self.assertTrue(all(not row["summary"] for row in characters.search("哪吒", local_only=True)["items"]))

    def test_search_keeps_exact_characters_first_and_their_own_avatars(self):
        wrong = record(22, "C.C. companion")
        exact = record(33, "C.C.", images={
            "medium": "https://lain.bgm.tv/pic/crt/l/22_unrelated.jpg",
            "large": "https://other.invalid/pic/crt/l/33_portrait.jpg",
            "small": "http://lain.bgm.tv/pic/crt/s/33_portrait.jpg",
        })
        data = {"data": [wrong, exact, exact, record(44, "C.C.", nsfw=True)]}
        with patch.object(characters.catalog, "public_json", return_value=(data, "stamp", False)) as upstream:
            result = characters.search(" Ｃ．Ｃ． ")
        upstream.assert_called_once_with(characters.SEARCH_PATH, {"keyword": "C.C.", "filter": {"nsfw": False}})
        self.assertEqual([item["id"] for item in result["items"]], [33, 22])
        self.assertEqual(result["items"][0]["image"], "https://lain.bgm.tv/pic/crt/s/33_portrait.jpg")

    def test_verified_alias_uses_the_corresponding_public_record(self):
        info = record(57309, "冨岡義勇", infobox=[{"key": "简体中文名", "value": "富冈义勇"}])
        with patch.object(characters.catalog, "public_json", return_value=(info, "stamp", False)) as upstream:
            item, = characters.search("富冈义勇")["items"]
        upstream.assert_called_once_with("/v0/characters/57309", ttl=characters.DETAIL_TTL)
        self.assertEqual((item["id"], item["name"], item["original"]), (57309, "富冈义勇", "冨岡義勇"))

    def test_fuzzy_provider_hits_need_a_name_or_alias_match(self):
        unrelated = record(22, "绢旗最爱")
        public_alias = record(33, "秋月冬実", infobox=[{"key": "别名", "value": [{"v": "绢狐幻月"}]}])
        data = {"data": [unrelated, public_alias]}
        with patch.object(characters.catalog, "public_json", return_value=(data, "stamp", False)):
            self.assertEqual(characters.search("绢狐幻月示例")["items"], [])
            matches = characters.search("绢狐幻月")["items"]
            self.assertEqual([item["id"] for item in matches], [33])
            self.assertEqual(matches[0]["aliases"], ["绢狐幻月"])

    def test_full_names_beyond_the_first_page_of_candidates_are_considered(self):
        rows = [record(identifier, "陆奥") for identifier in range(1, 10)]
        rows.append(record(33, "陆风铃"))
        with patch.object(characters.catalog, "public_json",
                          return_value=({"data": rows}, "stamp", False)):
            matches = characters.search("陆风铃")["items"]
        self.assertEqual([item["id"] for item in matches], [33])

    def test_mixed_script_name_requires_both_parts_on_the_same_record(self):
        kakashi = record(name_cn="旗木卡卡西")
        rows = [record(11, "旗木綱手"), record(12, "別のカカシ"), kakashi]
        with patch.object(characters.catalog, "public_json",
                          return_value=({"data": rows}, "stamp", False)):
            matches = characters.search("旗木カカシ")["items"]
        self.assertEqual([(item["id"], item["matchRank"]) for item in matches], [(6536, 3)])

    def test_shared_titles_use_collection_count_after_name_relevance(self):
        lion = record(16247, "セイバーライオン", infobox=[{"key": "别名", "value": "saber lion"}])
        lancelot = record(15076, "ランスロット", infobox=[{"key": "别名", "value": "Saber / Berserker"}],
                          stat={"collects": 52})
        altria = record(273, "アルトリア", infobox=[{"key": "职阶", "value": "Saber (セイバー / 剣士)"}],
                        stat={"collects": 2223})
        with patch.object(characters.catalog, "public_json",
                          return_value=({"data": [lion, lancelot, altria]}, "stamp", False)):
            matches = characters.search("Saber")["items"]
        self.assertEqual([item["id"] for item in matches], [273, 15076, 16247])
        self.assertEqual(matches[0]["aliases"], ["Saber", "セイバー", "剣士"])

    def test_display_name_matches_before_shared_aliases(self):
        scarecrow = record(17729, "カカシ", name_cn="稻草人",
                          infobox=[{"key": "别名", "value": "卡卡西"}])
        kakashi = record(name_cn="旗木卡卡西")
        with patch.object(characters.catalog, "public_json",
                          return_value=({"data": [scarecrow, kakashi]}, "stamp", False)):
            matches = characters.search("卡卡西")["items"]
            self.assertEqual([item["name"] for item in matches], ["旗木卡卡西", "稻草人"])

    def test_detail_date_source_and_animation_relationship(self):
        info = record(
            birth_mon=9, birth_day=15,
            infobox=[{"key": "生日", "value": [{"v": "９月１５日"}, {"v": "9/15"}]}],
        )
        anime = {"id": 2782, "type": 2, "name": "NARUTO -ナルト- 疾風伝", "name_cn": "火影忍者疾风传"}
        related = [anime, {"id": 20, "type": 1, "name": "Manga"}, anime, {"id": 30, "type": 4, "name": "Game"}]
        with patch.object(characters.catalog, "public_json", side_effect=[(info, "2026-11-25T00:00", False),
                          (related, "2026-11-24T00:00", True)]) as upstream:
            result = characters.detail("6536")
        item = result["item"]
        self.assertEqual(item["birthday"], {"month": 9, "day": 15, "source": item["url"],
                                            "sourceName": "Bangumi 角色资料"})
        self.assertEqual(item["subjects"], [{"id": 2782, "title": "火影忍者疾风传", "original": anime["name"],
                                            "url": "https://bgm.tv/subject/2782"}])
        self.assertEqual([call.args[0] for call in upstream.call_args_list],
                         ["/v0/characters/6536", "/v0/characters/6536/subjects"])
        self.assertEqual(result["fetchedAt"], "2026-11-24T00:00")
        self.assertTrue(result["stale"])

    def test_unavailable_appearance_data_keeps_verified_character_details(self):
        for unavailable in (ValueError("Upstream unavailable"), ({"invalid": []}, "stamp", False)):
            with self.subTest(unavailable=unavailable), patch.object(characters.catalog, "public_json", side_effect=[
                (record(birth_mon=9, birth_day=15), "2026-11-25T00:00", False), unavailable,
            ]):
                result = characters.detail(6536)
            self.assertTrue(result["incomplete"])
            self.assertEqual(result["item"]["birthday"]["month"], 9)
            self.assertEqual(result["item"]["subjects"], [])
            self.assertEqual(result["fetchedAt"], "2026-11-25T00:00")

    def test_incomplete_conflicting_and_impossible_birthdays_remain_unknown(self):
        for info in (
            record(birth_mon=9, summary="生日是9月15日"),
            record(infobox=[{"key": "生日", "value": "9月"}]),
            record(infobox=[{"key": "生日", "value": "3/7"}]),
            record(birth_mon=6, birth_day=31),
            record(birth_mon=True, birth_day=12),
            record(birth_mon=9, birth_day=15, infobox=[{"key": "生日", "value": "9月16日"}]),
            record(infobox=[{"key": "生日", "value": [{"v": "8月1日"}, {"v": "8月2日"}]}]),
            record(infobox=[{"key": "出生日期", "value": "1900-02-29"}]),
        ):
            with self.subTest(info=info), patch.object(characters.catalog, "public_json", side_effect=[
                (info, "stamp", False), ([], "stamp", False),
            ]):
                self.assertIsNone(characters.detail(6536)["item"]["birthday"])

    def test_explicit_birthday_formats_include_year_first_and_unambiguous_short_date(self):
        for value, expected in (("2000-02-29", (2, 29)), ("11/18", (11, 18)), ("１０月３日", (10, 3))):
            info = record(infobox=[{"key": "誕生日", "value": value}])
            with self.subTest(value=value), patch.object(characters.catalog, "public_json", side_effect=[
                (info, "stamp", False), ([], "stamp", False),
            ]):
                birthday = characters.detail(6536)["item"]["birthday"]
                self.assertEqual((birthday["month"], birthday["day"]), expected)

    def test_invalid_ids_and_wrong_record_do_not_load_relations(self):
        with patch.object(characters.catalog, "public_json") as upstream:
            for value in (0, "01", "6536/subjects", True, "１２３"):
                with self.subTest(value=value), self.assertRaises(characters.InvalidInput):
                    characters.detail(value)
            upstream.assert_not_called()
        with patch.object(characters.catalog, "public_json", return_value=(record(2), "stamp", False)) as upstream:
            with self.assertRaises(ValueError):
                characters.detail(6536)
            upstream.assert_called_once()


if __name__ == "__main__":
    unittest.main()
