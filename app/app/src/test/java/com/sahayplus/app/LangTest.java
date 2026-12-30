package com.sahayplus.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import java.io.File;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.xml.parsers.DocumentBuilderFactory;

public class LangTest {
    private static Map<String, String> strings(String folder) throws Exception {
        NodeList all = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File("src/main/res/" + folder + "/strings.xml")).getElementsByTagName("string");
        Map<String, String> out = new TreeMap<>();
        for (int i = 0; i < all.getLength(); i++) {
            Element e = (Element) all.item(i);
            if (!e.getAttribute("translatable").equals("false")) out.put(e.getAttribute("name"), e.getTextContent());
        }
        return out;
    }
    /** The %1$s in a text, in order of number: other languages may move them. */
    private static String gaps(String s) {
        TreeMap<String, String> out = new TreeMap<>();
        for (Matcher m = Pattern.compile("%\\d\\$s").matcher(s); m.find(); ) out.put(m.group(), "");
        return out.keySet().toString();
    }

    @Test public void everyTextIsThereInEveryLanguage() throws Exception {
        Map<String, String> en = strings("values");
        assertTrue(en.size() > 150);
        for (String lang : new String[]{"hi", "mr"}) {
            Map<String, String> other = strings("values-" + lang);
            assertEquals(en.keySet(), other.keySet());
            for (String k : en.keySet()) {
                assertEquals(lang + " " + k, gaps(en.get(k)), gaps(other.get(k)));
                assertTrue(lang + " " + k, other.get(k).matches("(?s).*\\p{IsDevanagari}.*"));
            }
        }
    }
    @Test public void timesAreSaidWithThePartOfTheDay() {
        assertEquals("8:05 PM", Day.clock(Day.time("20:05"), "en"));
        assertEquals("रात 8:05", Day.clock(Day.time("20:05"), "hi"));
        assertEquals("सुबह 8:00", Day.clock(Day.time("08:00"), "hi"));
        assertEquals("दुपारी 1:30", Day.clock(Day.time("13:30"), "mr"));
        assertEquals("रात्री 12:15", Day.clock(Day.time("00:15"), "mr"));
    }
}
