import urllib.request
import xml.etree.ElementTree as ET
import re
import time
import logging
from flask import Flask, render_template, jsonify

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

# In-memory cache
CACHE = {
    "data": None,
    "last_updated": 0
}
CACHE_DURATION = 600  # 10 minutes (in seconds)

def parse_html_content(content_html):
    """
    Split the HTML content of a release note entry into individual release items.
    Usually, Google release notes use <h3>Type</h3> followed by description elements.
    """
    if not content_html:
        return []
        
    # Standardize whitespace and clean up
    content_html = content_html.strip()
    
    # Split by h3 headers (e.g., <h3>Feature</h3>, <h3>Issue</h3>)
    parts = re.split(r'<h3[^>]*>(.*?)</h3>', content_html, flags=re.IGNORECASE)
    
    items = []
    # If content does not start with an h3, parts[0] is the text before the first h3.
    # We check if there's any content before the first h3.
    first_part = parts[0].strip()
    if first_part:
        # Check if it has any substantial content or just whitespace/empty tags
        clean_first = re.sub(r'<[^>]+>', '', first_part).strip()
        if clean_first:
            items.append({
                "type": "General",
                "body": first_part
            })
            
    # Process the matches: list looks like [pre_h3, type1, body1, type2, body2, ...]
    for i in range(1, len(parts), 2):
        if i + 1 < len(parts):
            note_type = parts[i].strip()
            note_body = parts[i+1].strip()
            if note_type and note_body:
                items.append({
                    "type": note_type,
                    "body": note_body
                })
                
    if not items and content_html:
        # Fallback if no h3 structure was detected
        items.append({
            "type": "General",
            "body": content_html
        })
        
    return items

def fetch_and_parse_feed():
    """
    Downloads the BigQuery release notes XML feed and parses it into standard JSON structure.
    """
    logger.info("Fetching BigQuery release notes from: %s", FEED_URL)
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
    }
    
    try:
        req = urllib.request.Request(FEED_URL, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as response:
            xml_data = response.read()
            
        root = ET.fromstring(xml_data)
        
        # Atom feed namespace map
        namespaces = {'atom': 'http://www.w3.org/2005/Atom'}
        
        entries = []
        # Find all <entry> elements in the Atom feed
        for entry in root.findall('atom:entry', namespaces):
            title_elem = entry.find('atom:title', namespaces)
            title = title_elem.text.strip() if title_elem is not None else "Unknown Date"
            
            updated_elem = entry.find('atom:updated', namespaces)
            updated = updated_elem.text.strip() if updated_elem is not None else ""
            
            # Find the alternative link (link to docs page)
            link_elem = entry.find("atom:link[@rel='alternate']", namespaces)
            if link_elem is None:
                link_elem = entry.find("atom:link", namespaces)
                
            link = link_elem.attrib.get('href', '') if link_elem is not None else ''
            
            content_elem = entry.find('atom:content', namespaces)
            content_html = content_elem.text if content_elem is not None else ''
            
            parsed_items = parse_html_content(content_html)
            
            for idx, item in enumerate(parsed_items):
                # Generate unique ID for each split release item
                safe_title_id = re.sub(r'[^a-zA-Z0-9]', '_', title)
                item_id = f"bq-{safe_title_id}-{idx}"
                
                entries.append({
                    "id": item_id,
                    "date": title,
                    "iso_date": updated,
                    "type": item["type"],
                    "body": item["body"],
                    "link": link
                })
                
        logger.info("Successfully fetched and parsed %d release note items", len(entries))
        return entries
        
    except Exception as e:
        logger.exception("Error while fetching or parsing release notes feed")
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_notes():
    now = time.time()
    
    # Check if cache is valid
    if CACHE["data"] is not None and (now - CACHE["last_updated"] < CACHE_DURATION):
        logger.info("Serving release notes from cache")
        return jsonify({
            "status": "success",
            "source": "cache",
            "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(CACHE["last_updated"])),
            "data": CACHE["data"]
        })
        
    try:
        data = fetch_and_parse_feed()
        CACHE["data"] = data
        CACHE["last_updated"] = now
        return jsonify({
            "status": "success",
            "source": "live",
            "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(now)),
            "data": data
        })
    except Exception as e:
        # If live fetch fails, fall back to cache if available
        if CACHE["data"] is not None:
            logger.warning("Live fetch failed, falling back to cache. Error: %s", str(e))
            return jsonify({
                "status": "partial_success",
                "source": "cache_fallback",
                "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(CACHE["last_updated"])),
                "error": str(e),
                "data": CACHE["data"]
            })
        else:
            return jsonify({
                "status": "error",
                "message": "Failed to retrieve release notes",
                "error": str(e)
            }), 500

if __name__ == '__main__':
    # Run server locally
    app.run(debug=True, host='127.0.0.1', port=5000)
