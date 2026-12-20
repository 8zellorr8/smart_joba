"""Track accounts that must replace an issued temporary password."""
from alembic import op
import sqlalchemy as sa

revision = "0014_account_passwords"
down_revision = "0013_course_content_revisions"
branch_labels = depends_on = None


def upgrade():
    op.add_column("users", sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column("users", "must_change_password")
