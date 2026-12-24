"""Optional 3D command-centre page, backed by the app's existing APIs."""

from flask import Blueprint, render_template

bp = Blueprint("command_center", __name__)


@bp.get("/cc")
def command_center():
    return render_template("cc.html")


def init_command_center(app):
    app.register_blueprint(bp)
