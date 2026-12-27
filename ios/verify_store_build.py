"""Validate a store build using an authenticated ASC GET callback returning data."""
from urllib.parse import urlencode


def unique(rows, label):
    if len(rows) != 1:
        raise ValueError(f"Expected exactly one {label}, found {len(rows)}")
    return rows[0]


def find_build(get, app_id, version, number):
    # Build numbers can repeat between release trains. Sorting does not
    # establish identity, even if the API returns a single result.
    query = urlencode({"filter[app]": app_id, "filter[version]": version,
                       "filter[platform]": "IOS"})
    train = unique(get("preReleaseVersions?" + query), "iOS release train")
    query = urlencode({"filter[app]": app_id, "filter[preReleaseVersion]": train["id"],
                       "filter[version]": str(number)})
    rows = get("builds?" + query)
    if not rows:
        return None
    build = unique(rows, "build")
    check_identity(get, build, version, number, train["id"])
    return build


def check_identity(get, build, version, number, train_id):
    train = get("builds/" + build["id"] + "/preReleaseVersion")
    attrs = train["attributes"]
    if (train["id"], attrs["platform"], attrs["version"], build["attributes"]["version"]) != (
            train_id, "IOS", version, str(number)):
        raise ValueError("Build, release train or platform mismatch")


def verify_link(get, store_id, expected_id, version, number, train_id):
    path = "appStoreVersions/" + store_id
    store = get(path)["attributes"]
    if (store["platform"], store["versionString"]) != ("IOS", version):
        raise ValueError("Unexpected App Store version")
    linked = get(path + "/build")
    if linked["id"] != expected_id:
        raise ValueError("Unexpected linked build UUID")
    check_identity(get, linked, version, number, train_id)
    attrs = linked["attributes"]
    if (attrs["processingState"], attrs["buildAudienceType"], attrs["expired"]) != (
            "VALID", "APP_STORE_ELIGIBLE", False):
        raise ValueError("Build is not eligible for review")
    return store["appStoreState"]
